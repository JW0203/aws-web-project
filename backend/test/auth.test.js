const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
process.env.DYNAMODB_ENDPOINT = 'http://127.0.0.1:8000';
const { ddb } = require('../dist/lib/dynamo');

function configuredHandler(key) {
  if (key === undefined) delete process.env.API_KEY;
  else process.env.API_KEY = key;
  delete require.cache[require.resolve('../dist/index')];
  return require('../dist/index').handler;
}

function event(key, method = 'GET', rawPath = '/pos') {
  return { requestContext: { http: { method } }, rawPath, headers: { 'x-api-key': key } };
}

test('Absent, empty and development keys cannot authorize PO reads or writes', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({}));
  for (const key of [undefined, '', '  ', 'local-dev-key']) {
    const handler = configuredHandler(key);
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
      assert.equal((await handler(event(key, method))).statusCode, 401);
    }
    assert.equal((await handler(event(undefined, 'GET', '/health'))).statusCode, 200);
  }
  assert.equal(send.mock.callCount(), 0);
});

test('Only a matching server key reaches the data layer', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({ Items: [] }));
  const key = randomBytes(32).toString('hex');
  const handler = configuredHandler(key);
  for (const other of [undefined, 'wrong', 'local-dev-key']) {
    assert.equal((await handler(event(other))).statusCode, 401);
  }
  const reply = await handler(event(key));
  assert.equal(reply.statusCode, 200);
  assert.equal(reply.headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(send.mock.callCount(), 1);
});

test('Default route dispatches PO and line paths without pathParameters', async t => {
  const key = randomBytes(32).toString('hex');
  const handler = configuredHandler(key);
  const send = t.mock.method(ddb, 'send', async () => ({ Items: [
    { sk: 'HEADER', version: 1, orderStatus: 'OPEN' },
    { sk: 'LINE#01', lineId: '01', version: 1, lineStatus: 'OPEN' },
  ] }));
  const invoke = (method, path) => handler({ ...event(key, method, '/pos/SYN-1' + path),
    body: JSON.stringify({ version: 1, notes: 'Test' }) });
  for (const [method, path, code] of [
    ['GET', '', 200], ['PATCH', '', 200], ['DELETE', '', 200],
    ['POST', '/lines', 201], ['PATCH', '/lines/01', 200], ['DELETE', '/lines/01', 200],
  ]) assert.equal((await invoke(method, path)).statusCode, code);
  assert.equal(send.mock.calls[0].arguments[0].input.ExpressionAttributeValues[':pk'], 'PO#SYN-1');
  const count = send.mock.callCount();
  for (const path of ['/lines', '/other/01', '/lines/01/extra']) {
    assert.equal((await invoke('DELETE', path)).statusCode, 404);
  }
  assert.equal(send.mock.callCount(), count);
});
