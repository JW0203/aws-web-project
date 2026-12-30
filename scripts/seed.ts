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
  pk: string; sk: string; ourPoNumber: string; vendor: string; poIssuedDate: string;
  customerPoNumber?: string; oaStatus: string; oaReceiptDate?: string; oaExpectedDate?: string;
  vendorEsd?: string; vendorEta?: string; nextFollowUpDate?: string; buyer?: string;
  notes?: string; orderStatus: string; headerOnly: boolean;
  createdAt: string; updatedAt: string; version: number;
  gsi1pk: string; gsi1sk: string; gsi2pk: string; gsi2sk: string;
};

function header(fields: Partial<HeaderRecord> & { ourPoNumber: string; vendor: string; poIssuedDate: string }): HeaderRecord {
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
    gsi2pk: fields.vendor,
    gsi2sk: fields.poIssuedDate,
    ...fields,
  };
}

function line(poNumber: string, lineId: string, fields: Record<string, unknown>) {
  return {
    pk: `PO#${poNumber}`,
    sk: `LINE#${lineId}`,
    ourPoNumber: poNumber,
    lineId,
    cancelledQty: 0,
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
  await put(header({ ourPoNumber: 'PO-2024-001', vendor: 'Acme Aerospace', poIssuedDate: '2024-10-01',
    customerPoNumber: 'CPO-5001', oaStatus: 'RECEIVED', oaReceiptDate: '2024-10-05',
    vendorEsd: '2024-11-01', orderStatus: 'RECEIVED',
    gsi1pk: 'RECEIVED', gsi1sk: '2024-10-01', headerOnly: false,
    notes: 'Fully received. Closed.' }));
  await put(line('PO-2024-001', '01', { partNumber: 'MS21042-3', orderedQty: 20, uom: 'EA', partDescription: 'Nut, Self-Locking', vendorEsd: '2024-11-01', firstConfirmedEsd: '2024-11-01', lineStatus: 'RECEIVED' }));
  await put(ship('PO-2024-001', '01', 'evt001', { shipQty: 20, shipDate: '2024-11-02' }));
  await put(recv('PO-2024-001', '01', 'evt002', { recvQty: 20, recvDate: '2024-11-08' }));

  // PO-002: Multi-line, partially received
  await put(header({ ourPoNumber: 'PO-2024-002', vendor: 'Delta Components', poIssuedDate: '2024-10-15',
    customerPoNumber: 'CPO-5002', oaStatus: 'RECEIVED', oaReceiptDate: '2024-10-18',
    vendorEsd: '2024-12-01', nextFollowUpDate: '2024-12-05',
    orderStatus: 'PARTIALLY_RECEIVED', gsi1pk: 'PARTIALLY_RECEIVED', gsi1sk: '2024-10-15',
    gsi2pk: 'Delta Components', gsi2sk: '2024-10-15', headerOnly: false }));
  await put(line('PO-2024-002', '01', { partNumber: 'AN960-10', orderedQty: 100, uom: 'EA', partDescription: 'Washer, Flat', lineStatus: 'RECEIVED' }));
  await put(line('PO-2024-002', '02', { partNumber: 'AN960-416', orderedQty: 50, uom: 'EA', partDescription: 'Washer, Flat', lineStatus: 'OPEN' }));
  await put(ship('PO-2024-002', '01', 'evt003', { shipQty: 100, shipDate: '2024-11-28' }));
  await put(recv('PO-2024-002', '01', 'evt004', { recvQty: 100, recvDate: '2024-12-02' }));

  // PO-003: Partial shipment, overdue follow-up
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await put(header({ ourPoNumber: 'PO-2024-003', vendor: 'Skyline Parts', poIssuedDate: '2024-11-01',
    oaStatus: 'PENDING', oaExpectedDate: '2024-11-10',
    vendorEsd: '2024-12-15', nextFollowUpDate: yesterday,
    orderStatus: 'PARTIALLY_SHIPPED', gsi1pk: 'PARTIALLY_SHIPPED', gsi1sk: '2024-11-01',
    gsi2pk: 'Skyline Parts', gsi2sk: '2024-11-01', headerOnly: false,
    notes: 'Follow-up overdue — waiting on partial shipment' }));
  await put(line('PO-2024-003', '01', { partNumber: 'NAS1149F0432P', orderedQty: 200, uom: 'EA', partDescription: 'Washer', vendorEsd: '2024-12-15', firstConfirmedEsd: '2024-12-01', lineStatus: 'PARTIALLY_SHIPPED' }));
  await put(ship('PO-2024-003', '01', 'evt005', { shipQty: 80, shipDate: '2024-12-10', trackingNumber: 'TRK-9988' }));

  // PO-004: Overdue OA
  await put(header({ ourPoNumber: 'PO-2024-004', vendor: 'Atlas Supply', poIssuedDate: '2024-11-05',
    oaStatus: 'PENDING', oaExpectedDate: '2024-11-12',
    vendorEsd: '2025-01-10',
    orderStatus: 'OPEN', headerOnly: false,
    notes: 'OA overdue — vendor has not responded' }));
  await put(line('PO-2024-004', '01', { partNumber: 'B1821-3-5', orderedQty: 10, uom: 'EA', partDescription: 'Bolt' }));

  // PO-005: Multiple UOMs
  await put(header({ ourPoNumber: 'PO-2024-005', vendor: 'Metro Materials', poIssuedDate: '2024-11-10',
    oaStatus: 'RECEIVED', oaReceiptDate: '2024-11-13',
    orderStatus: 'OPEN', headerOnly: false }));
  await put(line('PO-2024-005', '01', { partNumber: 'WIRE-20AWG-BLK', orderedQty: 500, uom: 'FT', partDescription: '20 AWG Wire, Black' }));
  await put(line('PO-2024-005', '02', { partNumber: 'CONN-D15M', orderedQty: 25, uom: 'EA', partDescription: 'D-Sub 15 Male Connector' }));

  // PO-006: On Hold (header-only)
  await put(header({ ourPoNumber: 'PO-2024-006', vendor: 'Summit Aviation', poIssuedDate: '2024-11-15',
    orderStatus: 'OPEN', headerOnly: true, notes: 'On hold — awaiting engineering approval' }));

  // PO-007: Cancelled
  await put(header({ ourPoNumber: 'PO-2024-007', vendor: 'Generic Supplier', poIssuedDate: '2024-10-01',
    orderStatus: 'CANCELLED', gsi1pk: 'CANCELLED', gsi1sk: '2024-10-01',
    gsi2pk: 'Generic Supplier', gsi2sk: '2024-10-01',
    headerOnly: true, notes: 'Cancelled — duplicate order' }));

  // PO-008: Closed, fully shipped and received
  await put(header({ ourPoNumber: 'PO-2024-008', vendor: 'Premier Fasteners', poIssuedDate: '2024-09-15',
    oaStatus: 'RECEIVED', oaReceiptDate: '2024-09-18',
    orderStatus: 'CLOSED', gsi1pk: 'CLOSED', gsi1sk: '2024-09-15',
    gsi2pk: 'Premier Fasteners', gsi2sk: '2024-09-15',
    headerOnly: false, notes: 'Closed — all items received' }));
  await put(line('PO-2024-008', '01', { partNumber: 'AN3-6A', orderedQty: 50, uom: 'EA', lineStatus: 'RECEIVED' }));
  await put(ship('PO-2024-008', '01', 'evt006', { shipQty: 50, shipDate: '2024-10-01' }));
  await put(recv('PO-2024-008', '01', 'evt007', { recvQty: 50, recvDate: '2024-10-07' }));

  // PO-009: Changed ESD (firstConfirmedEsd retained)
  await put(header({ ourPoNumber: 'PO-2024-009', vendor: 'TechAero Inc', poIssuedDate: '2024-11-20',
    oaStatus: 'RECEIVED', oaReceiptDate: '2024-11-22',
    vendorEsd: '2025-02-01',
    orderStatus: 'OPEN', headerOnly: false,
    notes: 'ESD revised from Jan to Feb by vendor' }));
  await put(line('PO-2024-009', '01', { partNumber: 'GS-16167-3', orderedQty: 4, uom: 'EA',
    partDescription: 'Gasket', vendorEsd: '2025-02-01', firstConfirmedEsd: '2025-01-15' }));

  // PO-010: Today's follow-up
  const today = new Date().toISOString().slice(0, 10);
  await put(header({ ourPoNumber: 'PO-2024-010', vendor: 'Eagle Avionics', poIssuedDate: '2024-11-25',
    oaStatus: 'PENDING', oaExpectedDate: today,
    nextFollowUpDate: today,
    vendorEsd: '2025-03-01',
    orderStatus: 'OPEN', headerOnly: false,
    notes: 'Follow-up due today' }));
  await put(line('PO-2024-010', '01', { partNumber: 'EA-AVN-7700', orderedQty: 2, uom: 'EA', partDescription: 'Transponder Module' }));

  console.log('Seed complete — 10 POs inserted.');
}

seed().catch((err) => { console.error(err); process.exit(1); });
