// Shared types for the backend Lambda

export interface POHeaderRecord {
  pk: string;                 // "PO#<ourPoNumber>"
  sk: string;                 // "HEADER"
  ourPoNumber: string;
  vendor: string;
  poIssuedDate: string;
  customerPoNumber?: string;
  oaStatus: string;
  oaReceiptDate?: string;
  oaExpectedDate?: string;
  vendorEsd?: string;
  vendorEta?: string;
  nextFollowUpDate?: string;
  buyer?: string;
  notes?: string;
  orderStatus: string;
  headerOnly: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
  gsi1pk: string;             // = orderStatus
  gsi1sk: string;             // = poIssuedDate
  gsi2pk: string;             // = vendor
  gsi2sk: string;             // = poIssuedDate
}

export interface POLineItemRecord {
  pk: string;
  sk: string;                 // "LINE#<lineId>"
  ourPoNumber: string;
  lineId: string;
  partNumber: string;
  orderedQty: number;
  cancelledQty: number;
  uom: string;
  partDescription?: string;
  vendorEsd?: string;
  vendorEta?: string;
  customerDueDate?: string;
  firstConfirmedEsd?: string;
  notes?: string;
  lineStatus: string;
  version: number;
}

export interface ShipmentEventRecord {
  pk: string;
  sk: string;                 // "SHIP#<lineId>#<eventId>"
  eventId: string;
  ourPoNumber: string;
  lineId: string;
  shipQty: number;
  shipDate: string;
  trackingNumber?: string;
  referenceNumber?: string;
  notes?: string;
  cancelled: boolean;
  recordedAt: string;
}

export interface ReceiptEventRecord {
  pk: string;
  sk: string;                 // "RECV#<lineId>#<eventId>"
  eventId: string;
  ourPoNumber: string;
  lineId: string;
  recvQty: number;
  recvDate: string;
  referenceNumber?: string;
  notes?: string;
  cancelled: boolean;
  shipmentUnconfirmed: boolean;
  recordedAt: string;
}

export interface LineSummary {
  shippedQty: number;
  receivedQty: number;
  effectiveOrderedQty: number;
  remainingToShip: number;
  remainingToReceive: number;
}
