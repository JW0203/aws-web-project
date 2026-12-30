import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { v4 as uuidv4 } from 'uuid';
import { ddb, TABLE } from '../lib/dynamo';
import { validateQuantityGuard, recalculateHeaderStatus } from './lines';
import { created, badRequest, serverError } from '../lib/response';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { ShipmentEventRecord, ReceiptEventRecord } from '../types';

// POST /pos/:id/lines/:lineId/shipments
export async function recordShipment(event: APIGatewayProxyEventV2) {
  try {
    const id = event.pathParameters?.id;
    const lineId = event.pathParameters?.lineId;
    if (!id || !lineId) return badRequest('Missing PO id or lineId');

    const body = JSON.parse(event.body ?? '{}');
    const { shipQty, shipDate } = body;
    if (!shipQty || !shipDate) return badRequest('shipQty and shipDate are required');
    if (shipQty <= 0) return badRequest('shipQty must be positive');

    const pk = `PO#${id}`;
    const guard = await validateQuantityGuard(pk, lineId, Number(shipQty), 'ship');
    if (!guard.allowed) return { statusCode: 422, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ message: guard.message }) };

    const eventId = uuidv4().split('-')[0];
    const now = new Date().toISOString();

    const record: ShipmentEventRecord = {
      pk,
      sk: `SHIP#${lineId}#${eventId}`,
      eventId,
      ourPoNumber: id,
      lineId,
      shipQty: Number(shipQty),
      shipDate,
      trackingNumber: body.trackingNumber,
      referenceNumber: body.referenceNumber,
      notes: body.notes,
      cancelled: false,
      recordedAt: now,
    };

    await ddb.send(new PutCommand({ TableName: TABLE, Item: record }));
    await recalculateHeaderStatus(pk, id);

    return created(record);
  } catch (err) {
    console.error('recordShipment error', err);
    return serverError();
  }
}

// POST /pos/:id/lines/:lineId/receipts
export async function recordReceipt(event: APIGatewayProxyEventV2) {
  try {
    const id = event.pathParameters?.id;
    const lineId = event.pathParameters?.lineId;
    if (!id || !lineId) return badRequest('Missing PO id or lineId');

    const body = JSON.parse(event.body ?? '{}');
    const { recvQty, recvDate } = body;
    if (!recvQty || !recvDate) return badRequest('recvQty and recvDate are required');
    if (recvQty <= 0) return badRequest('recvQty must be positive');

    const pk = `PO#${id}`;
    const guard = await validateQuantityGuard(pk, lineId, Number(recvQty), 'recv');
    if (!guard.allowed) return { statusCode: 422, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ message: guard.message }) };

    // Check if any shipment exists — warn if not
    const eventId = uuidv4().split('-')[0];
    const now = new Date().toISOString();

    // A receipt without a prior shipment is allowed but flagged
    const shipmentUnconfirmed = !(await hasShipment(pk, lineId));

    const record: ReceiptEventRecord = {
      pk,
      sk: `RECV#${lineId}#${eventId}`,
      eventId,
      ourPoNumber: id,
      lineId,
      recvQty: Number(recvQty),
      recvDate,
      referenceNumber: body.referenceNumber,
      notes: body.notes,
      cancelled: false,
      shipmentUnconfirmed,
      recordedAt: now,
    };

    await ddb.send(new PutCommand({ TableName: TABLE, Item: record }));
    await recalculateHeaderStatus(pk, id);

    const response = { ...record } as Record<string, unknown>;
    if (shipmentUnconfirmed) {
      response['warning'] = 'No matching shipment found. Please record the corresponding shipment or acknowledge this exception.';
    }

    return created(response);
  } catch (err) {
    console.error('recordReceipt error', err);
    return serverError();
  }
}

async function hasShipment(pk: string, lineId: string): Promise<boolean> {
  const { QueryCommand } = await import('@aws-sdk/lib-dynamodb');
  const result = await ddb.send(new QueryCommand({
    TableName: TABLE,
    KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
    ExpressionAttributeValues: { ':pk': pk, ':prefix': `SHIP#${lineId}#` },
    Limit: 1,
  }));
  return (result.Items?.length ?? 0) > 0;
}
