/**
 * seed.ts — Insert synthetic test POs into DynamoDB (local or AWS)
 *
 * Usage:
 *   # Local DynamoDB
 *   DYNAMODB_ENDPOINT=http://localhost:8000 npx ts-node scripts/seed.ts
 *
 *   # AWS (kiro-dev profile)
 *   AWS_PROFILE=kiro-dev npx ts-node scripts/seed.ts
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';

const ENDPOINT = process.env.DYNAMODB_ENDPOINT;
const TABLE = process.env.TABLE_NAME ?? 'POTracker';
const REGION = process.env.AWS_REGION ?? 'us-east-2';

const client = new DynamoDBClient(
  ENDPOINT ? { endpoint: ENDPOINT, region: REGION } : { region: REGION }
);
const ddb = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });

async function put(item: Record<string, unknown>) {
  await ddb.send(new PutCommand({ TableName: TABLE, Item: item }));
}

const now = new Date().toISOString();

type HeaderRecord = {
  pk: string; sk: string; ourPoNumber: string; poIssuedDate: string;
  oaStatus: string; oaReceiptDate?: string; oaExpectedDate?: string;
  vendorEsd?: string; vendorEta?: string; nextFollowUpDate?: string; buyer?: string;
  notes?: string; orderStatus: string; headerOnly: boolean;
  createdAt: string; updatedAt: string; version: number;
  gsi1pk: string; gsi1sk: string;
};

function header(fields: Partial<HeaderRecord> & { ourPoNumber: string; poIssuedDate: string }): HeaderRecord {
  return {
    pk: `PO#${fields.ourPoNumber}`,
    sk: 'HEADER',
    oaStatus: 'PENDING',
    orderStatus: 'OPEN',
    headerOnly: true,
    createdAt: now,
    updatedAt: now,
    version: 1,
    gsi1pk: fields.orderStatus ?? 'OPEN',
    gsi1sk: fields.poIssuedDate,
    ...fields,
  };
}

function line(poNumber: string, lineId: string, fields: Record<string, unknown>) {
  return {
    pk: `PO#${poNumber}`,
    sk: `LINE#${lineId}`,
    ourPoNumber: poNumber,
    lineId,
    lineStatus: 'OPEN',
    version: 1,
    ...fields,
  };
}

function ship(poNumber: string, lineId: string, eventId: string, fields: Record<string, unknown>) {
  return {
    pk: `PO#${poNumber}`,
    sk: `SHIP#${lineId}#${eventId}`,
    eventId,
    ourPoNumber: poNumber,
    lineId,
    cancelled: false,
    recordedAt: now,
    ...fields,
  };
}

function recv(poNumber: string, lineId: string, eventId: string, fields: Record<string, unknown>) {
  return {
    pk: `PO#${poNumber}`,
    sk: `RECV#${lineId}#${eventId}`,
    eventId,
    ourPoNumber: poNumber,
    lineId,
    cancelled: false,
    shipmentUnconfirmed: false,
    recordedAt: now,
    ...fields,
  };
}

async function seed() {
  console.log(`Seeding table: ${TABLE} ${ENDPOINT ? `(local: ${ENDPOINT})` : `(AWS: ${REGION})`}`);

  // PO-001: Single-line, fully received
  await put(header({ ourPoNumber: 'PO-2024-001', poIssuedDate: '2024-10-01',
    oaStatus: 'RECEIVED', oaReceiptDate: '2024-10-05',
    vendorEsd: '2024-11-01', orderStatus: 'RECEIVED',
    gsi1pk: 'RECEIVED', gsi1sk: '2024-10-01', headerOnly: false,
    notes: 'Fully received. Closed.' }));
  await put(line('PO-2024-001', '01', { vendorEsd: '2024-11-01', firstConfirmedEsd: '2024-11-01', lineStatus: 'RECEIVED' }));
  await put(ship('PO-2024-001', '01', 'evt001', { shipDate: '2024-11-02' }));
  await put(recv('PO-2024-001', '01', 'evt002', { recvDate: '2024-11-08' }));

  // PO-002: Multi-line, partially received
  await put(header({ ourPoNumber: 'PO-2024-002', poIssuedDate: '2024-10-15',
    oaStatus: 'RECEIVED', oaReceiptDate: '2024-10-18',
    vendorEsd: '2024-12-01', nextFollowUpDate: '2024-12-05',
    orderStatus: 'PARTIALLY_RECEIVED', gsi1pk: 'PARTIALLY_RECEIVED', gsi1sk: '2024-10-15',
    headerOnly: false }));
  await put(line('PO-2024-002', '01', { lineStatus: 'RECEIVED' }));
  await put(line('PO-2024-002', '02', { lineStatus: 'OPEN' }));
  await put(ship('PO-2024-002', '01', 'evt003', { shipDate: '2024-11-28' }));
  await put(recv('PO-2024-002', '01', 'evt004', { recvDate: '2024-12-02' }));

  // PO-003: Partial shipment, overdue follow-up
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await put(header({ ourPoNumber: 'PO-2024-003', poIssuedDate: '2024-11-01',
    oaStatus: 'PENDING', oaExpectedDate: '2024-11-10',
    vendorEsd: '2024-12-15', nextFollowUpDate: yesterday,
    orderStatus: 'PARTIALLY_SHIPPED', gsi1pk: 'PARTIALLY_SHIPPED', gsi1sk: '2024-11-01',
    headerOnly: false,
    notes: 'Follow-up overdue — waiting on partial shipment' }));
  await put(line('PO-2024-003', '01', { vendorEsd: '2024-12-15', firstConfirmedEsd: '2024-12-01', lineStatus: 'PARTIALLY_SHIPPED' }));
  await put(ship('PO-2024-003', '01', 'evt005', { shipDate: '2024-12-10', trackingNumber: 'TRK-9988' }));

  // PO-004: Overdue OA
  await put(header({ ourPoNumber: 'PO-2024-004', poIssuedDate: '2024-11-05',
    oaStatus: 'PENDING', oaExpectedDate: '2024-11-12',
    vendorEsd: '2025-01-10',
    orderStatus: 'OPEN', headerOnly: false,
    notes: 'OA overdue — vendor has not responded' }));
  await put(line('PO-2024-004', '01', {}));

  // PO-005: Two numbered lines
  await put(header({ ourPoNumber: 'PO-2024-005', poIssuedDate: '2024-11-10',
    oaStatus: 'RECEIVED', oaReceiptDate: '2024-11-13',
    orderStatus: 'OPEN', headerOnly: false }));
  await put(line('PO-2024-005', '01', {}));
  await put(line('PO-2024-005', '02', {}));

  // PO-006: On Hold (header-only)
  await put(header({ ourPoNumber: 'PO-2024-006', poIssuedDate: '2024-11-15',
    orderStatus: 'OPEN', headerOnly: true, notes: 'On hold — awaiting engineering approval' }));

  // PO-007: Cancelled
  await put(header({ ourPoNumber: 'PO-2024-007', poIssuedDate: '2024-10-01',
    orderStatus: 'CANCELLED', gsi1pk: 'CANCELLED', gsi1sk: '2024-10-01',

    headerOnly: true, notes: 'Cancelled — duplicate order' }));

  // PO-008: Closed, fully shipped and received
  await put(header({ ourPoNumber: 'PO-2024-008', poIssuedDate: '2024-09-15',
    oaStatus: 'RECEIVED', oaReceiptDate: '2024-09-18',
    orderStatus: 'CLOSED', gsi1pk: 'CLOSED', gsi1sk: '2024-09-15',

    headerOnly: false, notes: 'Closed — all items received' }));
  await put(line('PO-2024-008', '01', { lineStatus: 'RECEIVED' }));
  await put(ship('PO-2024-008', '01', 'evt006', { shipDate: '2024-10-01' }));
  await put(recv('PO-2024-008', '01', 'evt007', { recvDate: '2024-10-07' }));

  // PO-009: Changed ESD (firstConfirmedEsd retained)
  await put(header({ ourPoNumber: 'PO-2024-009', poIssuedDate: '2024-11-20',
    oaStatus: 'RECEIVED', oaReceiptDate: '2024-11-22',
    vendorEsd: '2025-02-01',
    orderStatus: 'OPEN', headerOnly: false,
    notes: 'ESD revised from Jan to Feb by vendor' }));
  await put(line('PO-2024-009', '01', { vendorEsd: '2025-02-01', firstConfirmedEsd: '2025-01-15' }));

  // PO-010: Today's follow-up
  const today = new Date().toISOString().slice(0, 10);
  await put(header({ ourPoNumber: 'PO-2024-010', poIssuedDate: '2024-11-25',
    oaStatus: 'PENDING', oaExpectedDate: today,
    nextFollowUpDate: today,
    vendorEsd: '2025-03-01',
    orderStatus: 'OPEN', headerOnly: false,
    notes: 'Follow-up due today' }));
  await put(line('PO-2024-010', '01', {}));

  console.log('Seed complete — 10 POs inserted.');
}

seed().catch((err) => { console.error(err); process.exit(1); });
