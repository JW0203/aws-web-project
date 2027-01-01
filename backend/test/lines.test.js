const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DYNAMODB_ENDPOINT = 'http://127.0.0.1:8000';
process.env.API_KEY = require('node:crypto').randomBytes(32).toString('hex');
const { ddb } = require('../dist/lib/dynamo');
const { handler: dispatch } = require('../dist/index');
const handler = event => dispatch({ ...event, headers: { 'x-api-key': process.env.API_KEY } });
const { blankLine, orderStatus } = require('../dist/handlers/lines');

const id = 'SYN-01';
const header = { pk: 'PO#' + id, sk: 'HEADER', version: 1, orderStatus: 'OPEN' };
function call(method, path, body, lineId) {
  return handler({ requestContext: { http: { method } }, rawPath: path,
    pathParameters: path === '/pos' ? {} : { id, lineId }, body: JSON.stringify(body) });
}
const path = '/pos/' + id + '/lines';

test('Create numbered lines and header in one transaction', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({}));
  const res = await call('POST', '/pos', { ourPoNumber: id, lineCount: 3 });
  assert.equal(res.statusCode, 201);
  const items = send.mock.calls[1].arguments[0].input.TransactItems.map(i => i.Put.Item);
  assert.equal(items[0].headerOnly, false);
  assert.deepEqual(items.slice(1).map(i => i.lineId), ['01', '02', '03']);
  assert.doesNotMatch(JSON.stringify(items), /partNumber|Qty|uom/);
});

test('Invalid counts and retired fields never write', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({}));
  for (const lineCount of [-1, 100, 1.2]) {
    assert.equal((await call('POST', '/pos', { ourPoNumber: id, lineCount })).statusCode, 400);
  }
  assert.equal((await call('POST', path, { orderedQty: 10 })).statusCode, 400);
  assert.equal((await call('POST', path + '/01/shipments', { shipQty: 10 }, '01')).statusCode, 404);
  assert.equal(send.mock.callCount(), 0);
});

test('Add a numbered line with only notes', async t => {
  const send = t.mock.method(ddb, 'send', async () => ({ Items: [header, blankLine(id, 3)] }));
  const res = await call('POST', path, { notes: 'Check Friday' });
  assert.equal(res.statusCode, 201);
  const line = send.mock.calls[1].arguments[0].input.TransactItems[0].Put.Item;
  assert.equal(line.lineId, '04');
  assert.equal(line.notes, 'Check Friday');
});

test('Edit and clear notes, update status and reject stale edits', async t => {
  const stored = blankLine(id, 1);
  const send = t.mock.method(ddb, 'send', async () => ({ Items: [header, { ...stored }] }));
  for (const notes of ['금요일 확인\n회신 대기', '']) {
    const result = await call('PATCH', path + '/01', { version: 1, notes, lineStatus: 'SHIPPED' }, '01');
    assert.equal(result.statusCode, 200);
    const ops = send.mock.calls.at(-1).arguments[0].input.TransactItems;
    assert.equal(ops[0].Update.ExpressionAttributeValues[':notes'], notes);
    assert.equal(ops[1].Update.ExpressionAttributeValues[':s'], 'SHIPPED');
  }
  assert.equal((await call('PATCH', path + '/01', { version: 0, notes: 'stale' }, '01')).statusCode, 409);
});

test('Legacy lines and history keep notes without item or quantity fields', async t => {
  const old = { ...blankLine(id, 1), partNumber: 'PRIVATE', orderedQty: 5, uom: 'EA', notes: 'Keep me' };
  t.mock.method(ddb, 'send', async () => ({ Items: [header, old, { sk: 'SHIP#01#1', shipQty: 3 }] }));
  const result = await call('GET', '/pos/' + id);
  assert.equal(result.statusCode, 200);
  assert.match(result.body, /Keep me/);
  assert.doesNotMatch(result.body, /PRIVATE|Qty|uom/);
});

test('Manual status rolls up across lines', () => {
  const status = (...states) => orderStatus(states.map(lineStatus => ({ lineStatus })));
  assert.equal(status('OPEN', 'SHIPPED'), 'PARTIALLY_SHIPPED');
  assert.equal(status('RECEIVED', 'OPEN'), 'PARTIALLY_RECEIVED');
  assert.equal(status('CANCELLED', 'RECEIVED'), 'RECEIVED');
  assert.equal(status('CANCELLED'), 'CANCELLED');
});

test('Orders remain visible when a scan page contains only lines', async t => {
  let pages = 0;
  t.mock.method(ddb, 'send', async () => ++pages === 1
    ? { Items: [], LastEvaluatedKey: { pk: header.pk, sk: 'LINE#50' } }
    : { Items: [header] });
  const result = await call('GET', '/pos');
  assert.equal(JSON.parse(result.body).count, 1);
  assert.equal(pages, 2);
});

test('Receipt timestamps and AOG survive edits and undo restores shipment status', async t => {
  let current = { ...blankLine(id, 1), lineStatus: 'SHIPPED', customerDueDate: '2026-12-01' };
  t.mock.method(ddb, 'send', async () => ({ Items: [header, current] }));
  const patch = async body => {
    const result = await call('PATCH', path + '/01', { version: current.version, ...body }, '01');
    assert.equal(result.statusCode, 200);
    assert.doesNotMatch(result.body, /customerDueDate|previousStatus/);
    return JSON.parse(result.body);
  };
  const receipt = await patch({ lineStatus: 'RECEIVED', aog: true });
  assert.ok(receipt.receivedAt);
  assert.equal((await patch({ notes: 'Done' })).receivedAt, receipt.receivedAt);
  const undone = await patch({ lineStatus: 'OPEN', restorePrevious: true });
  assert.equal(undone.lineStatus, 'SHIPPED');
  assert.equal(undone.receivedAt, undefined);
  assert.equal(undone.aog, true);
  assert.equal((await patch({ aog: false })).aog, false);
});

test('Reject obsolete dates and non-boolean AOG flags', async () => {
  for (const body of [{ customerDueDate: '2026-12-31' }, { aog: 'false' }]) {
    assert.equal((await call('POST', path, body)).statusCode, 400);
  }
});

test('Recognize confirmed old receipts without overriding a deliberate undo', async t => {
  const legacy = { ...blankLine(id, 1) };
  const rows = [{ ...header, orderStatus: 'RECEIVED' }, legacy,
    { pk: header.pk, sk: 'RECV#01#1', lineId: '01', recvDate: '2026-12-31' }];
  t.mock.method(ddb, 'send', async () => ({ Items: structuredClone(rows) }));
  const read = async () => JSON.parse((await call('GET', '/pos/' + id)).body).lines[0];
  assert.equal((await read()).receivedAt, '2026-12-31');
  legacy.receiptManaged = true;
  assert.equal((await read()).lineStatus, 'OPEN');
});

test('Cancelled and closed POs reject every line mutation before writing', async t => {
  let orderStatus;
  t.mock.method(ddb, 'send', async command => {
    assert.equal(command.constructor.name, 'QueryCommand');
    return { Items: [{ ...header, orderStatus }, blankLine(id, 1)] };
  });
  for (orderStatus of ['CANCELLED', 'CLOSED']) {
    assert.equal((await call('POST', path, {})).statusCode, 409);
    for (const method of ['PATCH', 'DELETE']) {
      const result = await call(method, path + '/01', { version: 1, lineStatus: 'RECEIVED' }, '01');
      assert.equal(result.statusCode, 409);
    }
  }
});
