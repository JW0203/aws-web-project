import { QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { ddb, TABLE } from '../lib/dynamo';
import { ok, created, notFound, badRequest, conflict, serverError } from '../lib/response';
import type { POLineItemRecord, POHeaderRecord } from '../types';

const statuses = ['OPEN', 'PARTIALLY_SHIPPED', 'SHIPPED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'];
const editable = ['vendorEsd', 'vendorEta', 'aog', 'notes', 'lineStatus'] as const;

// Read pre-checkbox receipts without rewriting historical records.
export function applyLegacyReceipts(items: Record<string, any>[]) {
  const complete = new Set(items.filter(row => row.sk === 'HEADER' && row.orderStatus === 'RECEIVED').map(row => row.pk));
  const receipts = new Map<string, string>();
  for (const row of items) {
    if (!row.sk.startsWith('RECV#') || row.cancelled || !row.recvDate) continue;
    const key = row.pk + '#' + row.lineId;
    if ((receipts.get(key) ?? '') < row.recvDate) receipts.set(key, row.recvDate);
  }
  for (const line of items) {
    if (!line.sk.startsWith('LINE#') || line.receiptManaged || line.receivedAt || line.lineStatus === 'CANCELLED') continue;
    const date = receipts.get(line.pk + '#' + line.lineId);
    if (date && (complete.has(line.pk) || line.lineStatus === 'RECEIVED')) {
      line.lineStatus = 'RECEIVED';
      line.receivedAt = date;
    }
  }
}

export function orderStatus(lines: POLineItemRecord[]) {
  const active = lines.map(l => l.lineStatus).filter(s => s !== 'CANCELLED');
  if (!active.length) return 'CANCELLED';
  if (active.every(s => s === 'RECEIVED')) return 'RECEIVED';
  if (active.some(s => s === 'RECEIVED' || s === 'PARTIALLY_RECEIVED')) return 'PARTIALLY_RECEIVED';
  if (active.every(s => s === 'SHIPPED')) return 'SHIPPED';
  return active.some(s => s !== 'OPEN') ? 'PARTIALLY_SHIPPED' : 'OPEN';
}

export function blankLine(id: string, number: number): POLineItemRecord {
  const lineId = String(number).padStart(2, '0');
  return { pk: 'PO#' + id, sk: 'LINE#' + lineId, ourPoNumber: id,
    lineId, lineStatus: 'OPEN', version: 1 };
}

async function save(event: APIGatewayProxyEventV2, mode: 'add' | 'edit' | 'cancel') {
  const { id, lineId } = event.pathParameters ?? {};
  if (!id || (mode !== 'add' && !lineId)) return badRequest('Missing PO or line number');
  try {
    const body = JSON.parse(event.body ?? '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) return badRequest('Invalid line');
    if ('restorePrevious' in body && (mode !== 'edit' || body.restorePrevious !== true || body.lineStatus !== 'OPEN')) {
      return badRequest('Invalid receipt change');
    }
    if (Object.keys(body).some(k => k !== 'version' && k !== 'restorePrevious' && !editable.some(f => f === k))) {
      return badRequest('Unsupported line field');
    }
    for (const key of editable) {
      if (key in body && typeof body[key] !== (key === 'aog' ? 'boolean' : 'string')) return badRequest('Invalid line field');
    }
    if (body.notes?.length > 2000) return badRequest('Notes cannot exceed 2000 characters');
    if ('lineStatus' in body && !statuses.includes(body.lineStatus)) return badRequest('Invalid status');
    const pk = 'PO#' + id;
    const result = await ddb.send(new QueryCommand({
      TableName: TABLE, ConsistentRead: true, KeyConditionExpression: 'pk = :pk',
      ExpressionAttributeValues: { ':pk': pk },
    }));
    if (result.LastEvaluatedKey) return conflict('Order too large to update safely');
    const items = result.Items ?? [];
    applyLegacyReceipts(items);
    const header = items.find(i => i.sk === 'HEADER') as POHeaderRecord | undefined;
    if (!header) return notFound('PO not found');
    if (header.orderStatus === 'CANCELLED' || header.orderStatus === 'CLOSED') {
      return conflict('Cannot change lines on a cancelled or closed PO.');
    }
    const lines = items.filter(i => i.sk.startsWith('LINE#')) as POLineItemRecord[];
    const next = Math.max(0, ...lines.map(l => Number(l.lineId))) + 1;
    const line = mode === 'add' ? blankLine(id, next) : lines.find(l => l.lineId === lineId);
    if (!line) return notFound('Line not found');
    if (mode !== 'add' && body.version !== line.version) return conflict('Reload the latest line before editing.');
    const originalStatus = line.lineStatus;
    const changes: Record<string, string | number | boolean> = {};
    for (const key of editable) {
      if (key in body && mode !== 'cancel') changes[key] = body[key];
    }
    if (mode === 'cancel') changes.lineStatus = 'CANCELLED';
    const removed = ['customerDueDate'];
    if (changes.lineStatus && changes.lineStatus !== originalStatus) changes.receiptManaged = true;
    if (changes.lineStatus === 'RECEIVED' && originalStatus !== 'RECEIVED') {
      changes.receivedAt = new Date().toISOString();
      changes.previousStatus = originalStatus;
    } else if (originalStatus === 'RECEIVED' && changes.lineStatus && changes.lineStatus !== 'RECEIVED') {
      if (body.restorePrevious === true) changes.lineStatus = line.previousStatus || 'OPEN';
      removed.push('receivedAt', 'previousStatus');
      delete line.receivedAt;
      delete line.previousStatus;
    }
    Reflect.deleteProperty(line, 'customerDueDate');
    if (changes.vendorEsd && !line.firstConfirmedEsd) changes.firstConfirmedEsd = changes.vendorEsd;
    const previous = line.version;
    if (mode === 'add') lines.push(line);
    else changes.version = previous + 1;
    Object.assign(line, changes);
    const status = mode !== 'add' && originalStatus === line.lineStatus
      ? header.orderStatus : orderStatus(lines);
    const names: Record<string, string> = { '#version': 'version' };
    const values: Record<string, string | number | boolean> = { ':old': previous };
    const assignments = Object.entries(changes).map(([key, value]) => {
      names['#' + key] = key;
      values[':' + key] = value;
      return '#' + key + ' = :' + key;
    });
    await ddb.send(new TransactWriteCommand({ TransactItems: [
      mode === 'add' ? { Put: { TableName: TABLE, Item: line, ConditionExpression: 'attribute_not_exists(pk)' } }
        : { Update: { TableName: TABLE, Key: { pk, sk: line.sk },
          UpdateExpression: 'SET ' + assignments.join(', ') + ' REMOVE ' + removed.join(', '), ConditionExpression: '#version = :old',
          ExpressionAttributeNames: names, ExpressionAttributeValues: values } },
      { Update: { TableName: TABLE, Key: { pk, sk: 'HEADER' },
        UpdateExpression: 'SET headerOnly = :no, orderStatus = :s, gsi1pk = :s, updatedAt = :now, #v = :next',
        ConditionExpression: '#v = :old', ExpressionAttributeNames: { '#v': 'version' },
        ExpressionAttributeValues: { ':no': false, ':s': status, ':now': new Date().toISOString(),
          ':old': header.version, ':next': header.version + 1 } } },
    ] }));
    return mode === 'add' ? created(line) : ok(line);
  } catch (err) {
    if (err instanceof SyntaxError) return badRequest('Invalid JSON');
    if ((err as Error).name === 'TransactionCanceledException') return conflict('Order changed. Refresh and retry.');
    return serverError();
  }
}

export const addLine = (event: APIGatewayProxyEventV2) => save(event, 'add');
export const updateLine = (event: APIGatewayProxyEventV2) => save(event, 'edit');
export const cancelLine = (event: APIGatewayProxyEventV2) => save(event, 'cancel');
