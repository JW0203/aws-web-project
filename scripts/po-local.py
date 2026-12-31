"""Supervise local PO Tracker servers on macOS. Never adopt existing listeners."""
import argparse
import errno
import fcntl
import json
import os
from pathlib import Path
import signal
import socket
import subprocess as sp
import sys
import time
from urllib.request import build_opener, ProxyHandler

ROOT = Path(__file__).resolve().parents[1]
RUN = ROOT / '.runtime'
HOST = '127.0.0.1'
API, UI = 3001, 5173
HTTP = build_opener(ProxyHandler({}))


def url(port):
    return f'http://{HOST}:{port}'


def occupied(port):
    with socket.socket() as sock:
        sock.settimeout(1)
        result = sock.connect_ex((HOST, port))
        if result not in (0, errno.ECONNREFUSED):
            raise OSError(result, os.strerror(result))
        return result == 0


def healthy(port, check_table=False):
    try:
        path = '/health' if port == API else '/'
        with HTTP.open(url(port) + path, timeout=2) as response:
            body = response.read()
        if port == UI:
            return b'id="root"' in body
        if json.loads(body)['status'] != 'ok':
            return False
        if check_table:
            with HTTP.open(url(API) + '/pos?pageSize=1', timeout=3) as response:
                return isinstance(json.load(response)['items'], list)
        return True
    except (OSError, ValueError, KeyError, TypeError):
        return False


def lock():
    handle = (RUN / 'lock').open('a')
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        return None
    return handle


def running():
    handle = lock()
    if handle is None:
        return True
    handle.close()
    return False


def environment():
    env = {k: v for k, v in os.environ.items() if not k.startswith('AWS_')}
    env.update(AWS_ACCESS_KEY_ID='local', AWS_SECRET_ACCESS_KEY='local',
               AWS_REGION='us-east-2', AWS_EC2_METADATA_DISABLED='true',
               DYNAMODB_ENDPOINT=url(8000), TABLE_NAME='POTracker',
               API_KEY='local-dev-key', VITE_API_KEY='local-dev-key',
               VITE_API_BASE_URL=url(API), PO_LOCAL_PORT=str(API))
    return env


def launch(port):
    if occupied(port):
        raise RuntimeError(f'Port {port} is occupied. Leaving the existing process alone.')
    if port == API:
        folder, args = 'backend', ['local-server.js']
    else:
        folder = 'frontend'
        args = ['node_modules/vite/bin/vite.js', '--host', HOST, '--port', str(UI), '--strictPort']
    with (RUN / f'{port}.log').open('a') as log:
        child = sp.Popen(['node', *args], cwd=ROOT / folder, env=environment(),
                         stdout=log, stderr=sp.STDOUT)
    print(f'{time.ctime()} started {port} pid={child.pid}', flush=True)
    return child


def shutdown(child):
    if child.poll() is None:
        child.send_signal(signal.SIGCONT)
        child.terminate()
        try:
            child.wait(timeout=4)
        except sp.TimeoutExpired:
            child.kill()
            child.wait()


def supervise(sleep=time.sleep):
    guard = lock()
    if guard is None:
        return
    children = {}
    failures = {API: 0, UI: 0}
    retries = {API: [], UI: []}
    stop = RUN / 'stop'
    signal.signal(signal.SIGTERM, lambda *_: stop.touch())
    try:
        while not stop.exists():
            for port in (API, UI):
                child = children.get(port)
                if child is None or child.poll() is not None:
                    now = time.monotonic()
                    retries[port] = [t for t in retries[port] if now - t < 60]
                    if len(retries[port]) >= 4:
                        raise RuntimeError(f'Restart limit reached on {port}')
                    retries[port].append(now)
                    children[port] = launch(port)
                    failures[port] = 0
                elif healthy(port):
                    failures[port] = 0
                else:
                    failures[port] += 1
                    if failures[port] == 3:
                        child.send_signal(signal.SIGCONT)
                    if failures[port] >= 5:
                        shutdown(child)
            sleep(1)
    finally:
        for child in children.values():
            shutdown(child)
        guard.close()


def stop_servers():
    if not running():
        print('No managed servers. External processes left untouched.')
        return
    (RUN / 'stop').touch()
    for _ in range(100):
        if not running():
            return
        time.sleep(.2)
    sys.exit('Shutdown incomplete. Check supervisor.log.')


def ensure_database():
    if occupied(8000):
        return
    # Never use a remote Docker context or create a replacement database.
    for path in (Path.home() / '.docker/run/docker.sock', Path('/var/run/docker.sock')):
        if path.is_socket():
            sp.run(['docker', '--host', f'unix://{path}', 'start', 'dynamodb-local'],
                   check=True, timeout=25)
            for _ in range(20):
                if occupied(8000):
                    return
                time.sleep(.5)
            break
    sys.exit('Start Docker Desktop and check DynamoDB Local. See README.md.')


def start():
    if running():
        return
    for port in (API, UI):
        if occupied(port):
            sys.exit(f'Port {port} already in use. No process was stopped.')
    ensure_database()
    sp.run(['node', 'node_modules/typescript/bin/tsc', '--noEmitOnError'],
           cwd=ROOT / 'backend', check=True, env=environment())
    (RUN / 'stop').unlink(missing_ok=True)
    with (RUN / 'supervisor.log').open('a') as log:
        worker = sp.Popen([sys.executable, str(Path(__file__).resolve()), 'serve',
                           *(['--test'] if API == 13001 else [])], cwd=ROOT, stdin=sp.DEVNULL,
                          stdout=log, stderr=sp.STDOUT, start_new_session=True)
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline and worker.poll() is None:
        if running() and healthy(API, True) and healthy(UI):
            return
        time.sleep(.4)
    if worker.poll() is None:
        stop_servers()
    sys.exit(f'Start failed. Check {RUN} logs and the POTracker table.')


def main():
    global RUN, API, UI
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['start', 'stop', 'restart', 'status', 'serve'])
    parser.add_argument('--test', action='store_true', help='Alternate ports, same local database')
    args = parser.parse_args()
    if args.test:
        RUN = RUN / 'test'
        API, UI = 13001, 15173
    RUN.mkdir(mode=0o700, parents=True, exist_ok=True)
    if args.action == 'serve':
        return supervise()
    if args.action in ('stop', 'restart'):
        stop_servers()
        if args.action == 'stop':
            return
    if args.action in ('start', 'restart'):
        start()
    managed = running()
    api, ui = healthy(API, True), healthy(UI)
    print(f'Supervisor: {managed} | API + table: {api} | UI: {ui} {url(UI)}')
    if not (managed and api and ui):
        sys.exit(1)


if __name__ == '__main__':
    try:
        main()
    except (OSError, sp.SubprocessError) as error:
        sys.exit(f'Local supervisor: {error}')
