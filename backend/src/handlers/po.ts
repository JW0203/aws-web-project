import { GetCommand, PutCommand, TransactWriteCommand, UpdateCommand, QueryCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE } from '../lib/dynamo';
import { blankLine, applyLegacyReceipts } from './lines';
import { ok, created, notFound, conflict, badRequest, serverError } from '../lib/response';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { POHeaderRecord, POLineItemRecord, ShipmentEventRecord, ReceiptEventRecord } from '../types';

// GET /pos
export async function listPOs(event: APIGatewayProxyEventV2) {
  try {
    const qs = event.queryStringParameters ?? {};
    const statusFilter = qs['status'];
    const search = qs['search']?.toLowerCase();
    // Dashboard: one paginated pass for headers and minimal per-line tracking data.
    if (qs.tracking === '1') {
      const headers: POHeaderRecord[] = [];
      const rows: Record<string, any>[] = [];
      const tracking = new Map<string, object[]>();
      let cursor: import("@aws-sdk/lib-dynamodb").ScanCommandOutput["LastEvaluatedKey"];
      do {
        const page = await ddb.send(new ScanCommand({
          TableName: TABLE, ConsistentRead: true, ExclusiveStartKey: cursor,
          FilterExpression: 'sk = :h OR begins_with(sk, :l) OR begins_with(sk, :r)',
          ExpressionAttributeValues: { ':h': 'HEADER', ':l': 'LINE#', ':r': 'RECV#' },
        }));
        rows.push(...(page.Items ?? []));
        cursor = page.LastEvaluatedKey;
      } while (cursor);
      applyLegacyReceipts(rows);
      for (const row of rows) {
        if (row.sk === 'HEADER') {
          if ((!statusFilter || row.orderStatus === statusFilter) &&
              (!search || row.ourPoNumber.toLowerCase().includes(search))) headers.push(row as POHeaderRecord);
        } else if (row.sk.startsWith('LINE#')) {
          const { lineId, vendorEta, lineStatus, aog } = row;
          const group = tracking.get(row.pk) ?? [];
          group.push({ lineId, vendorEta, lineStatus, aog });
          tracking.set(row.pk, group);
        }
      }
      return ok({ items: headers.map(h => ({ ...h, tracking: tracking.get(h.pk) ?? [] })), count: headers.length });
    }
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
    } else {
      // A scan limit counts line records too. Continue until the header page is full.
      let cursor = pageToken ? JSON.parse(Buffer.from(pageToken, 'base64').toString()) : undefined;
      items = [];
      do {
        const page = await ddb.send(new ScanCommand({
          TableName: TABLE,
          FilterExpression: 'sk = :header',
          ExpressionAttributeValues: { ':header': 'HEADER' },
          Limit: pageSize - items.length,
          ExclusiveStartKey: cursor,
        }));
        items.push(...(page.Items ?? []) as POHeaderRecord[]);
        cursor = page.LastEvaluatedKey;
      } while (cursor && items.length < pageSize);
    }

    if (search) {
      items = items.filter(i => i.ourPoNumber.toLowerCase().includes(search));
    }

    return ok({ items, count: items.length });
  } catch (err) {
    console.error('listPOs error', err);
    return serverError();
  }
}

function validReceipt(status: unknown, date: unknown) {
  if (status === 'RECEIVED') {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(date);
    return Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(date);
  }
  return (status === 'PENDING' || status === 'NOT_REQUIRED') && (date === undefined || date === '');
}

// POST /pos
export async function createPO(event: APIGatewayProxyEventV2) {
  try {
    const body = JSON.parse(event.body ?? '{}');
    const { ourPoNumber, lineCount = 0 } = body;
    if (!Number.isInteger(lineCount) || lineCount < 0 || lineCount > 99) {
      return badRequest('Enter 0 to 99 initial lines');
    }
    const oaStatus = body.oaStatus ?? 'PENDING';
    if (!validReceipt(oaStatus, body.oaReceiptDate)) return badRequest('Invalid OA status or receipt date');
    const poIssuedDate = body.poIssuedDate || new Date().toISOString().slice(0, 10);

    if (typeof ourPoNumber !== 'string' || !ourPoNumber.trim()) {
      return badRequest('ourPoNumber is required');
    }

    if (!/^[A-Za-z0-9_-]+$/.test(ourPoNumber)) {
      return badRequest('Use only letters, digits, hyphens and underscores for PO#');
    }
    const pk = `PO#${ourPoNumber}`;
    const existing = await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk, sk: 'HEADER' } }));
    if (existing.Item) return conflict(`PO ${ourPoNumber} already exists`);

    const now = new Date().toISOString();
    const record: POHeaderRecord = {
      pk,
      sk: 'HEADER',
      ourPoNumber: ourPoNumber.trim(),
      poIssuedDate,
      oaStatus,
      oaReceiptDate: body.oaReceiptDate || undefined,
      oaExpectedDate: body.oaExpectedDate,
      vendorEsd: body.vendorEsd,
      vendorEta: body.vendorEta,
      nextFollowUpDate: body.nextFollowUpDate,
      buyer: body.buyer,
      notes: body.notes,
      orderStatus: 'OPEN',
      headerOnly: lineCount === 0,
      createdAt: now,
      updatedAt: now,
      version: 1,
      gsi1pk: 'OPEN',
      gsi1sk: poIssuedDate,
    };

    const put = { TableName: TABLE, Item: record, ConditionExpression: 'attribute_not_exists(pk)' };
    if (lineCount) {
      const lines = Array.from({ length: lineCount }, (_, i) => ({
        Put: { ...put, Item: blankLine(record.ourPoNumber, i + 1) },
      }));
      await ddb.send(new TransactWriteCommand({ TransactItems: [{ Put: put }, ...lines] }));
    } else {
      await ddb.send(new PutCommand(put));
    }
    return created(record);
  } catch (err) {
    if (['ConditionalCheckFailedException', 'TransactionCanceledException'].includes((err as Error).name)) {
      return conflict('PO or line already exists. Refresh and retry.');
    }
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
      TableName: TABLE, ConsistentRead: true,
      KeyConditionExpression: 'pk = :pk',
      ExpressionAttributeValues: { ':pk': pk },
    }));

    const items = result.Items ?? [];
    applyLegacyReceipts(items);
    const header = items.find((i) => i.sk === 'HEADER') as POHeaderRecord | undefined;
    if (!header) return notFound(`PO ${id} not found`);

    const lines = items.filter((i) => i.sk.startsWith('LINE#')) as POLineItemRecord[];
    const shipments = items.filter((i) => i.sk.startsWith('SHIP#')) as ShipmentEventRecord[];
    const receipts = items.filter((i) => i.sk.startsWith('RECV#')) as ReceiptEventRecord[];

    lines.sort((a, b) => Number(a.lineId) - Number(b.lineId));
    return ok({ header, lines, shipments, receipts });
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

    if ('oaStatus' in updates || 'oaReceiptDate' in updates) {
      if (!validReceipt(updates.oaStatus, updates.oaReceiptDate)) return badRequest('Invalid OA status or receipt date');
      if (updates.oaStatus !== 'RECEIVED') updates.oaReceiptDate = '';
    }

    // Build update expression dynamically from provided fields
    const allowed = [
      'poIssuedDate', 'oaStatus', 'oaReceiptDate',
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
