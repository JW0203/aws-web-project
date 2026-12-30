import { GetCommand, PutCommand, UpdateCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE } from '../lib/dynamo';
import { computeLineSummary } from '../lib/quantities';
import { deriveOrderStatus } from '../lib/status';
import { ok, created, notFound, badRequest, conflict, serverError } from '../lib/response';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { POLineItemRecord, POHeaderRecord, ShipmentEventRecord, ReceiptEventRecord } from '../types';

// POST /pos/:id/lines
export async function addLine(event: APIGatewayProxyEventV2) {
  try {
    const id = event.pathParameters?.id;
    if (!id) return badRequest('Missing PO id');

    const body = JSON.parse(event.body ?? '{}');
    const { partNumber, orderedQty, uom } = body;
    if (!partNumber || orderedQty == null || !uom) {
      return badRequest('partNumber, orderedQty, and uom are required');
    }
    if (orderedQty <= 0) return badRequest('orderedQty must be positive');

    const pk = `PO#${id}`;

    // Check PO exists and get current lines to generate lineId
    const result = await ddb.send(new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: 'pk = :pk',
      ExpressionAttributeValues: { ':pk': pk },
    }));
    const items = result.Items ?? [];
    const header = items.find((i) => i.sk === 'HEADER') as POHeaderRecord | undefined;
    if (!header) return notFound(`PO ${id} not found`);

    const existingLines = items.filter((i) => i.sk.startsWith('LINE#'));
    const lineNum = existingLines.length + 1;
    const lineId = String(lineNum).padStart(2, '0');
    const sk = `LINE#${lineId}`;
    const now = new Date().toISOString();

    const vendorEsd = body.vendorEsd as string | undefined;

    const line: POLineItemRecord = {
      pk,
      sk,
      ourPoNumber: id,
      lineId,
      partNumber: String(partNumber),
      orderedQty: Number(orderedQty),
      cancelledQty: 0,
      uom,
      partDescription: body.partDescription,
      vendorEsd,
      vendorEta: body.vendorEta,
      customerDueDate: body.customerDueDate,
      firstConfirmedEsd: vendorEsd ?? undefined,
      notes: body.notes,
      lineStatus: 'OPEN',
      version: 1,
    };

    await ddb.send(new PutCommand({ TableName: TABLE, Item: line }));

    // Update header: headerOnly → false, orderStatus stays OPEN
    await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: { pk, sk: 'HEADER' },
      UpdateExpression: 'SET headerOnly = :false, updatedAt = :now',
      ExpressionAttributeValues: { ':false': false, ':now': now },
    }));

    return created({ ...line, shippedQty: 0, receivedQty: 0, effectiveOrderedQty: orderedQty, remainingToShip: orderedQty, remainingToReceive: orderedQty });
  } catch (err) {
    console.error('addLine error', err);
    return serverError();
  }
}

// PATCH /pos/:id/lines/:lineId
export async function updateLine(event: APIGatewayProxyEventV2) {
  try {
    const id = event.pathParameters?.id;
    const lineId = event.pathParameters?.lineId;
    if (!id || !lineId) return badRequest('Missing PO id or lineId');

    const body = JSON.parse(event.body ?? '{}');
    const { version, ...updates } = body;
    if (version === undefined) return badRequest('version is required');

    const pk = `PO#${id}`;
    const sk = `LINE#${lineId}`;
    const now = new Date().toISOString();

    const allowed = ['partNumber', 'orderedQty', 'uom', 'partDescription', 'vendorEsd', 'vendorEta', 'customerDueDate', 'notes'];
    const expParts: string[] = ['#updatedAt = :updatedAt', '#ver = :newVersion'];
    const names: Record<string, string> = { '#updatedAt': 'updatedAt', '#ver': 'version' };
    const values: Record<string, unknown> = {
      ':updatedAt': now,
      ':newVersion': version + 1,
      ':expectedVersion': version,
    };

    for (const key of allowed) {
      if (key in updates) {
        const ph = `#f_${key}`;
        const vph = `:v_${key}`;
        expParts.push(`${ph} = ${vph}`);
        names[ph] = key;
        values[vph] = updates[key];
      }
    }

    // Write-once: set firstConfirmedEsd only if vendorEsd is new and firstConfirmedEsd not yet set
    if ('vendorEsd' in updates && updates.vendorEsd) {
      const existing = await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk, sk } }));
      if (existing.Item && !existing.Item['firstConfirmedEsd']) {
        expParts.push('#firstConfirmedEsd = :firstEsd');
        names['#firstConfirmedEsd'] = 'firstConfirmedEsd';
        values[':firstEsd'] = updates.vendorEsd;
      }
    }

    const result = await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: { pk, sk },
      UpdateExpression: `SET ${expParts.join(', ')}`,
      ConditionExpression: '#ver = :expectedVersion',
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
      ReturnValues: 'ALL_NEW',
    }));

    return ok(result.Attributes);
  } catch (err: unknown) {
    if ((err as { name?: string }).name === 'ConditionalCheckFailedException') {
      return conflict('Record was updated by another operation. Please refresh and try again.');
    }
    console.error('updateLine error', err);
    return serverError();
  }
}

// DELETE /pos/:id/lines/:lineId — cancels line
export async function cancelLine(event: APIGatewayProxyEventV2) {
  try {
    const id = event.pathParameters?.id;
    const lineId = event.pathParameters?.lineId;
    if (!id || !lineId) return badRequest('Missing PO id or lineId');

    const body = JSON.parse(event.body ?? '{}');
    const { version } = body;
    if (version === undefined) return badRequest('version is required');

    const pk = `PO#${id}`;
    const sk = `LINE#${lineId}`;
    const now = new Date().toISOString();

    // Get current line to validate cancelledQty constraint
    const existing = await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk, sk } }));
    if (!existing.Item) return notFound(`Line ${lineId} not found`);

    // Validate the line exists before cancelling
    if (!existing.Item) return notFound(`Line ${lineId} not found`);
    const result = await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: { pk, sk },
      UpdateExpression: 'SET lineStatus = :cancelled, cancelledQty = orderedQty, updatedAt = :now, #ver = :newVersion',
      ConditionExpression: '#ver = :expectedVersion',
      ExpressionAttributeNames: { '#ver': 'version' },
      ExpressionAttributeValues: {
        ':cancelled': 'CANCELLED',
        ':now': now,
        ':newVersion': version + 1,
        ':expectedVersion': version,
      },
    }));

    // Recalculate header order status
    await recalculateHeaderStatus(pk, id);

    return ok(result.Attributes);
  } catch (err: unknown) {
    if ((err as { name?: string }).name === 'ConditionalCheckFailedException') {
      return conflict('Record was updated by another operation. Please refresh and try again.');
    }
    console.error('cancelLine error', err);
    return serverError();
  }
}

// Internal helper: recalculate and persist header orderStatus after a line/event change
export async function recalculateHeaderStatus(pk: string, _poNumber: string) {
  const result = await ddb.send(new QueryCommand({
    TableName: TABLE,
    KeyConditionExpression: 'pk = :pk',
    ExpressionAttributeValues: { ':pk': pk },
  }));
  const items = result.Items ?? [];
  const header = items.find((i) => i.sk === 'HEADER') as POHeaderRecord | undefined;
  if (!header || header.headerOnly) return;

  const lines = items.filter((i) => i.sk.startsWith('LINE#')) as POLineItemRecord[];
  const shipments = items.filter((i) => i.sk.startsWith('SHIP#')) as ShipmentEventRecord[];
  const receipts = items.filter((i) => i.sk.startsWith('RECV#')) as ReceiptEventRecord[];

  const summaries = lines.map((l) =>
    computeLineSummary(
      l.orderedQty, l.cancelledQty,
      shipments.filter((s) => s.lineId === l.lineId),
      receipts.filter((r) => r.lineId === l.lineId)
    )
  );

  const newStatus = deriveOrderStatus(summaries, header.orderStatus as never);
  const now = new Date().toISOString();

  if (newStatus !== header.orderStatus) {
    await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: { pk, sk: 'HEADER' },
      UpdateExpression: 'SET orderStatus = :status, gsi1pk = :status, updatedAt = :now',
      ExpressionAttributeValues: { ':status': newStatus, ':now': now },
    }));
  }
}

// Internal: validate that adding qty won't exceed effective ordered qty
export async function validateQuantityGuard(
  pk: string, lineId: string,
  newQty: number, type: 'ship' | 'recv'
): Promise<{ allowed: boolean; message?: string }> {
  const result = await ddb.send(new QueryCommand({
    TableName: TABLE,
    KeyConditionExpression: 'pk = :pk',
    ExpressionAttributeValues: { ':pk': pk },
  }));
  const items = result.Items ?? [];
  const line = items.find((i) => i.sk === `LINE#${lineId}`) as POLineItemRecord | undefined;
  if (!line) return { allowed: false, message: 'Line not found' };

  const shipments = items.filter((i) => i.sk.startsWith(`SHIP#${lineId}#`)) as ShipmentEventRecord[];
  const receipts = items.filter((i) => i.sk.startsWith(`RECV#${lineId}#`)) as ReceiptEventRecord[];
  const summary = computeLineSummary(line.orderedQty, line.cancelledQty, shipments, receipts);

  if (type === 'ship' && newQty > summary.remainingToShip) {
    return { allowed: false, message: `Shipment quantity ${newQty} exceeds remaining to ship (${summary.remainingToShip})` };
  }
  if (type === 'recv' && newQty > summary.remainingToReceive) {
    return { allowed: false, message: `Receipt quantity ${newQty} exceeds remaining to receive (${summary.remainingToReceive})` };
  }
  return { allowed: true };
}
