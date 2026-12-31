"""Exercise real child processes without binding ports or touching project servers."""
import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('local', Path(__file__).with_name('po-local.py'))
local = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local)


class SupervisorTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        local.RUN = Path(temp.name)

    def test_lock(self):
        with local.lock():
            self.assertTrue(local.running())
            self.assertIsNone(local.lock())
        self.assertFalse(local.running())

    def test_external_listener(self):
        with patch.object(local, 'occupied', return_value=True), patch.object(local.sp, 'Popen') as spawn:
            with self.assertRaisesRegex(RuntimeError, 'occupied'):
                local.launch(local.API)
            spawn.assert_not_called()

    def test_existing_database_is_reused(self):
        with patch.object(local, 'occupied', return_value=True), patch.object(local.sp, 'run') as run:
            local.ensure_database()
            run.assert_not_called()

    def test_stopped_database_uses_local_docker(self):
        with patch.object(local, 'occupied', side_effect=[False, True]), \
             patch.object(Path, 'is_socket', return_value=True), patch.object(local.sp, 'run') as run:
            local.ensure_database()
            command = run.call_args.args[0]
            self.assertTrue(command[2].startswith('unix://'))
            self.assertEqual(command[-2:], ['start', 'dynamodb-local'])

    def exercise(self, crash):
        children = []
        def spawn(port):
            child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'])
            children.append(child)
            self.addCleanup(local.shutdown, child)
            return child

        ticks = 0
        def tick(_):
            nonlocal ticks
            ticks += 1
            if crash and ticks == 1:
                children[0].terminate()
                children[0].wait(timeout=3)
            if len(children) == 3 or ticks > 9:
                (local.RUN / 'stop').touch()

        with patch.object(local, 'launch', side_effect=spawn) as launch, \
             patch.object(local, 'healthy', side_effect=lambda port: port == local.UI):
            local.supervise(sleep=tick)
        self.assertEqual([c.args[0] for c in launch.call_args_list], [local.API, local.UI, local.API])
        self.assertTrue(all(p.poll() is not None for p in children))
        self.assertFalse(local.running())

    def test_crash_recovery(self):
        self.exercise(True)

    def test_unhealthy_recovery(self):
        self.exercise(False)


if __name__ == '__main__':
    unittest.main()
