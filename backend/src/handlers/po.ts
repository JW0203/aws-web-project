import { GetCommand, PutCommand, UpdateCommand, QueryCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE } from '../lib/dynamo';
import { computeLineSummary } from '../lib/quantities';
import { deriveLineStatus } from '../lib/status';
import { ok, created, notFound, conflict, badRequest, serverError } from '../lib/response';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { POHeaderRecord, POLineItemRecord, ShipmentEventRecord, ReceiptEventRecord } from '../types';

// GET /pos
export async function listPOs(event: APIGatewayProxyEventV2) {
  try {
    const qs = event.queryStringParameters ?? {};
    const statusFilter = qs['status'];
    const vendorFilter = qs['vendor'];
    const search = qs['search']?.toLowerCase();
    const pageToken = qs['pageToken'];
    const pageSize = Math.min(parseInt(qs['pageSize'] ?? '50', 10), 100);

    let items: POHeaderRecord[];

    if (statusFilter) {
      // Use GSI-Status
      const result = await ddb.send(new QueryCommand({
        TableName: TABLE,
        IndexName: 'GSI-Status',
        KeyConditionExpression: 'gsi1pk = :status',
        ExpressionAttributeValues: { ':status': statusFilter },
        ScanIndexForward: false,
        Limit: pageSize,
        ExclusiveStartKey: pageToken ? JSON.parse(Buffer.from(pageToken, 'base64').toString()) : undefined,
      }));
      items = (result.Items ?? []) as POHeaderRecord[];
    } else if (vendorFilter) {
      // Use GSI-Vendor
      const result = await ddb.send(new QueryCommand({
        TableName: TABLE,
        IndexName: 'GSI-Vendor',
        KeyConditionExpression: 'gsi2pk = :vendor',
        ExpressionAttributeValues: { ':vendor': vendorFilter },
        ScanIndexForward: false,
        Limit: pageSize,
        ExclusiveStartKey: pageToken ? JSON.parse(Buffer.from(pageToken, 'base64').toString()) : undefined,
      }));
      items = (result.Items ?? []) as POHeaderRecord[];
    } else {
      // Scan for all PO headers
      const result = await ddb.send(new ScanCommand({
        TableName: TABLE,
        FilterExpression: 'sk = :header',
        ExpressionAttributeValues: { ':header': 'HEADER' },
        Limit: pageSize,
        ExclusiveStartKey: pageToken ? JSON.parse(Buffer.from(pageToken, 'base64').toString()) : undefined,
      }));
      items = (result.Items ?? []) as POHeaderRecord[];
    }

    // Client-side search filter (ourPoNumber, vendor, customerPoNumber)
    if (search) {
      items = items.filter(
        (i) =>
          i.ourPoNumber.toLowerCase().includes(search) ||
          i.vendor.toLowerCase().includes(search) ||
          (i.customerPoNumber ?? '').toLowerCase().includes(search)
      );
    }

    return ok({ items, count: items.length });
  } catch (err) {
    console.error('listPOs error', err);
    return serverError();
  }
}

// POST /pos
export async function createPO(event: APIGatewayProxyEventV2) {
  try {
    const body = JSON.parse(event.body ?? '{}');
    const { ourPoNumber, vendor, poIssuedDate } = body;

    if (!ourPoNumber || !vendor || !poIssuedDate) {
      return badRequest('ourPoNumber, vendor, and poIssuedDate are required');
    }

    const pk = `PO#${ourPoNumber.trim()}`;
    const existing = await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk, sk: 'HEADER' } }));
    if (existing.Item) return conflict(`PO ${ourPoNumber} already exists`);

    const now = new Date().toISOString();
    const record: POHeaderRecord = {
      pk,
      sk: 'HEADER',
      ourPoNumber: ourPoNumber.trim(),
      vendor: vendor.trim(),
      poIssuedDate,
      customerPoNumber: body.customerPoNumber,
      oaStatus: 'PENDING',
      oaReceiptDate: undefined,
      oaExpectedDate: body.oaExpectedDate,
      vendorEsd: body.vendorEsd,
      vendorEta: body.vendorEta,
      nextFollowUpDate: body.nextFollowUpDate,
      buyer: body.buyer,
      notes: body.notes,
      orderStatus: 'OPEN',
      headerOnly: true,
      createdAt: now,
      updatedAt: now,
      version: 1,
      gsi1pk: 'OPEN',
      gsi1sk: poIssuedDate,
      gsi2pk: vendor.trim(),
      gsi2sk: poIssuedDate,
    };

    await ddb.send(new PutCommand({ TableName: TABLE, Item: record }));
    return created(record);
  } catch (err) {
    console.error('createPO error', err);
    return serverError();
  }
}

// GET /pos/:id
export async function getPO(event: APIGatewayProxyEventV2) {
  try {
    const id = event.pathParameters?.id;
    if (!id) return badRequest('Missing PO id');

    const pk = `PO#${id}`;
    const result = await ddb.send(new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: 'pk = :pk',
      ExpressionAttributeValues: { ':pk': pk },
    }));

    const items = result.Items ?? [];
    const header = items.find((i) => i.sk === 'HEADER') as POHeaderRecord | undefined;
    if (!header) return notFound(`PO ${id} not found`);

    const lines = items.filter((i) => i.sk.startsWith('LINE#')) as POLineItemRecord[];
    const shipments = items.filter((i) => i.sk.startsWith('SHIP#')) as ShipmentEventRecord[];
    const receipts = items.filter((i) => i.sk.startsWith('RECV#')) as ReceiptEventRecord[];

    // Attach derived quantities to each line
    const linesWithSummary = lines.map((line) => {
      const lineShipments = shipments.filter((s) => s.lineId === line.lineId);
      const lineReceipts = receipts.filter((r) => r.lineId === line.lineId);
      const summary = computeLineSummary(line.orderedQty, line.cancelledQty, lineShipments, lineReceipts);
      return { ...line, ...summary, lineStatus: deriveLineStatus(summary) };
    });

    return ok({ header, lines: linesWithSummary, shipments, receipts });
  } catch (err) {
    console.error('getPO error', err);
    return serverError();
  }
}

// PATCH /pos/:id
export async function updatePO(event: APIGatewayProxyEventV2) {
  try {
    const id = event.pathParameters?.id;
    if (!id) return badRequest('Missing PO id');

    const body = JSON.parse(event.body ?? '{}');
    const { version, ...updates } = body;
    if (version === undefined) return badRequest('version is required');

    const pk = `PO#${id}`;
    const now = new Date().toISOString();

    // Build update expression dynamically from provided fields
    const allowed = [
      'vendor', 'poIssuedDate', 'customerPoNumber', 'oaStatus', 'oaReceiptDate',
      'oaExpectedDate', 'vendorEsd', 'vendorEta', 'nextFollowUpDate',
      'buyer', 'notes', 'orderStatus',
    ];

    const expParts: string[] = ['#updatedAt = :updatedAt', '#ver = :newVersion'];
    const names: Record<string, string> = { '#updatedAt': 'updatedAt', '#ver': 'version' };
    const values: Record<string, unknown> = {
      ':updatedAt': now,
      ':newVersion': version + 1,
      ':expectedVersion': version,
    };

    for (const key of allowed) {
      if (key in updates) {
        const placeholder = `#f_${key}`;
        const valuePlaceholder = `:v_${key}`;
        expParts.push(`${placeholder} = ${valuePlaceholder}`);
        names[placeholder] = key;
        values[valuePlaceholder] = updates[key];
      }
    }

    // Keep GSI keys in sync
    if ('orderStatus' in updates) {
      expParts.push('#gsi1pk = :gsi1pk');
      names['#gsi1pk'] = 'gsi1pk';
      values[':gsi1pk'] = updates.orderStatus;
    }
    if ('vendor' in updates) {
      expParts.push('#gsi2pk = :gsi2pk');
      names['#gsi2pk'] = 'gsi2pk';
      values[':gsi2pk'] = updates.vendor;
    }

    const result = await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: { pk, sk: 'HEADER' },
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
    console.error('updatePO error', err);
    return serverError();
  }
}

// DELETE /pos/:id  — marks as CANCELLED (soft delete)
export async function deletePO(event: APIGatewayProxyEventV2) {
  try {
    const id = event.pathParameters?.id;
    if (!id) return badRequest('Missing PO id');

    const body = JSON.parse(event.body ?? '{}');
    const { version } = body;
    if (version === undefined) return badRequest('version is required');

    const pk = `PO#${id}`;
    const now = new Date().toISOString();

    await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: { pk, sk: 'HEADER' },
      UpdateExpression: 'SET orderStatus = :cancelled, gsi1pk = :cancelled, updatedAt = :now, #ver = :newVersion',
      ConditionExpression: '#ver = :expectedVersion',
      ExpressionAttributeNames: { '#ver': 'version' },
      ExpressionAttributeValues: {
        ':cancelled': 'CANCELLED',
        ':now': now,
        ':newVersion': version + 1,
        ':expectedVersion': version,
      },
    }));

    return ok({ message: 'PO cancelled', ourPoNumber: id });
  } catch (err: unknown) {
    if ((err as { name?: string }).name === 'ConditionalCheckFailedException') {
      return conflict('Record was updated by another operation. Please refresh and try again.');
    }
    console.error('deletePO error', err);
    return serverError();
  }
}
