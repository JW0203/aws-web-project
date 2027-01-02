const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DYNAMODB_ENDPOINT = 'http://127.0.0.1:8000';
process.env.API_KEY = require('node:crypto').randomBytes(32).toString('hex');
const { ddb } = require('../dist/lib/dynamo');
const { handler: dispatch } = require('../dist/index');
const handler = event => dispatch({ ...event, headers: { 'x-api-key': process.env.API_KEY } });
function request(method, body) {
  return handler({
    requestContext: { http: { method } },
    rawPath: method === 'POST' ? '/pos' : '/pos/SYN-1',
    pathParameters: { id: 'SYN-1' },
    body: JSON.stringify(body),
  });
}

test('Reject incomplete registration before writing', async t => {
  const send = t.mock.method(ddb, 'send', () => assert.fail('Unexpected DB access'));
  assert.equal((await request('POST', {})).statusCode, 400);
  assert.equal(send.mock.callCount(), 0);
});

const po = { ourPoNumber: 'SYN-1' };
test('Register a new PO with version 1', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({}));
  assert.equal((await request('POST', po)).statusCode, 201);
  const item = send.mock.calls[1].arguments[0].input.Item;
  assert.equal(item.pk, 'PO#SYN-1');
  assert.equal(item.version, 1);
  assert.match(item.poIssuedDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(item.orderStatus, 'OPEN');
});

test('Reject duplicate registration without a second write', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({ Item: po }));
  assert.equal((await request('POST', po)).statusCode, 409);
  assert.equal(send.mock.callCount(), 1);
});

test('Update notes with a version check', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({ Attributes: { version: 2 } }));
  assert.equal((await request('PATCH', { version: 1, notes: 'Updated' })).statusCode, 200);
  const input = send.mock.calls[0].arguments[0].input;
  assert.equal(input.ConditionExpression, '#ver = :expectedVersion');
  assert.equal(input.ExpressionAttributeValues[':newVersion'], 2);
  assert.equal(input.ExpressionAttributeValues[':v_notes'], 'Updated');
});

test('Return conflict when another user changed the PO', async t => {
  t.mock.method(ddb, 'send', async () => {
    throw Object.assign(new Error(), { name: 'ConditionalCheckFailedException' });
  });
  assert.equal((await request('PATCH', { version: 1, notes: 'test' })).statusCode, 409);
});

const legacy = { ...po, sk: 'HEADER', vendor: 'PRIVATE', vendorId: 'PRIVATE',
  gsi2pk: 'PRIVATE', gsi2sk: 'PRIVATE', vendorEsd: '2026-12-30' };

test('Discard legacy identity fields on creation', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({}));
  const result = await request('POST', legacy);
  assert.equal(result.statusCode, 201);
  assert.doesNotMatch(JSON.stringify(send.mock.calls[1].arguments[0].input.Item), /PRIVATE/);
});

test('Exclude old supplier fields from details and updates', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({ Items: [legacy], Attributes: legacy }));
  for (const method of ['GET', 'PATCH']) {
    const response = await request(method, { ...legacy, version: 1 });
    assert.equal(response.statusCode, 200);
    assert.doesNotMatch(response.body, /PRIVATE/);
    assert.match(response.body, /2026-12-30/);
  }
  assert.doesNotMatch(JSON.stringify(send.mock.calls[1].arguments[0].input), /PRIVATE/);
});

test('Search PO numbers only and redact old list records', async t => {
  t.mock.method(ddb, 'send', async () => ({ Items: [legacy] }));
  for (const [search, count] of [['PRIVATE', 0], ['syn-1', 1]]) {
    const response = await handler({ requestContext: { http: { method: 'GET' } },
      rawPath: '/pos', queryStringParameters: { search } });
    assert.equal(JSON.parse(response.body).count, count);
    assert.doesNotMatch(response.body, /PRIVATE/);
  }
});

test('Never store, expose or search legacy customer PO numbers', async t => {
  const input = { ...po, customerPoNumber: 'HIDDEN-REF' };
  const header = { ...input, sk: 'HEADER' };
  const send = t.mock.method(ddb, 'send', async () => ({ Items: [header], Attributes: header }));
  for (const method of ['POST', 'PATCH', 'GET']) {
    const response = await request(method, { ...input, version: 1 });
    assert.equal(response.statusCode, method === 'POST' ? 201 : 200);
    assert.doesNotMatch(response.body, /customerPoNumber|HIDDEN-REF/);
  }
  for (const call of send.mock.calls) {
    assert.doesNotMatch(JSON.stringify(call.arguments[0].input), /customerPoNumber|HIDDEN-REF/);
  }
  for (const [search, count] of [['hidden-ref', 0], ['syn-1', 1]]) {
    const result = await handler({ requestContext: { http: { method: 'GET' } },
      rawPath: '/pos', queryStringParameters: { search } });
    assert.equal(JSON.parse(result.body).count, count);
    assert.doesNotMatch(result.body, /customerPoNumber|HIDDEN-REF/);
  }
});

test('OA receipt and reversal are independent of line receipts', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({}));
  const receipt = { oaStatus: 'RECEIVED', oaReceiptDate: '2026-12-30' };
  assert.equal((await request('POST', { ...po, ...receipt })).statusCode, 201);
  const item = send.mock.calls[1].arguments[0].input.Item;
  assert.equal(item.oaReceiptDate, receipt.oaReceiptDate);
  assert.equal(item.orderStatus, 'OPEN');
  for (const change of [receipt, { oaStatus: 'PENDING' }]) {
    assert.equal((await request('PATCH', { version: 1, ...change })).statusCode, 200);
    const values = send.mock.calls.at(-1).arguments[0].input.ExpressionAttributeValues;
    assert.equal(values[':v_oaReceiptDate'], change.oaReceiptDate ?? '');
    assert.equal(values[':v_oaStatus'], change.oaStatus);
    assert.ok(!(':v_orderStatus' in values));
  }
});

test('Reject inconsistent OA dates before writing', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({}));
  for (const change of [{ oaStatus: 'RECEIVED' }, { oaReceiptDate: '2026-01-01' },
    { oaStatus: 'RECEIVED', oaReceiptDate: '2026-02-30' }]) {
    assert.equal((await request('PATCH', { version: 1, ...change })).statusCode, 400);
  }
  assert.equal(send.mock.callCount(), 0);
});

test('Reject unsafe PO path segments without writing', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({}));
  for (const ourPoNumber of ['SYN 1', 'SYN/1', 'SYN#1', 'SYN?1', '..', 'SYN%20', ' SYN']) {
    assert.equal((await request('POST', { ourPoNumber })).statusCode, 400);
  }
  assert.equal(send.mock.callCount(), 0);
  assert.equal((await request('POST', { ourPoNumber: 'Syn_01-A' })).statusCode, 201);
});
