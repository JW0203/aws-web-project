// Core entity types for the PO Tracking System

export type OAStatus = 'PENDING' | 'RECEIVED' | 'NOT_REQUIRED';

export type OrderStatus =
  | 'OPEN'
  | 'PARTIALLY_SHIPPED'
  | 'SHIPPED'
  | 'PARTIALLY_RECEIVED'
  | 'RECEIVED'
  | 'CLOSED'
  | 'CANCELLED';

export type LineStatus =
  | 'OPEN'
  | 'PARTIALLY_SHIPPED'
  | 'SHIPPED'
  | 'PARTIALLY_RECEIVED'
  | 'RECEIVED'
  | 'CANCELLED';

export interface POHeader {
  ourPoNumber: string;
  poIssuedDate: string;         // ISO-8601 date
  oaStatus: OAStatus;
  oaReceiptDate?: string;
  oaExpectedDate?: string;
  vendorEsd?: string;
  vendorEta?: string;
  nextFollowUpDate?: string;
  buyer?: string;
  notes?: string;
  orderStatus: OrderStatus;
  headerOnly: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface POLineItem {
  ourPoNumber: string;
  lineId: string;
  vendorEsd?: string;
  vendorEta?: string;
  aog?: boolean;
  receivedAt?: string;
  previousStatus?: string;
  firstConfirmedEsd?: string;
  notes?: string;
  lineStatus: LineStatus;
  version: number;

}

export interface ShipmentEvent {
  eventId: string;
  ourPoNumber: string;
  lineId: string;
  shipDate: string;
  trackingNumber?: string;
  referenceNumber?: string;
  notes?: string;
  cancelled: boolean;
  recordedAt: string;
}

export interface ReceiptEvent {
  eventId: string;
  ourPoNumber: string;
  lineId: string;
  recvDate: string;
  referenceNumber?: string;
  notes?: string;
  cancelled: boolean;
  shipmentUnconfirmed: boolean;
  recordedAt: string;
}

// Full PO with lines and events — returned by GET /pos/:id
export interface POFull {
  header: POHeader;
  lines: POLineItem[];
  shipments: ShipmentEvent[];
  receipts: ReceiptEvent[];
}

// List response from GET /pos
export interface POListResponse {
  items: POHeader[];
  nextPageToken?: string;
  total?: number;
}

// Forms
export interface CreatePOInput {
  ourPoNumber: string;
  poIssuedDate?: string;
  oaExpectedDate?: string;
  vendorEsd?: string;
  vendorEta?: string;
  nextFollowUpDate?: string;
  buyer?: string;
  notes?: string;
}

export interface UpdatePOInput extends Partial<CreatePOInput> {
  oaStatus?: OAStatus;
  oaReceiptDate?: string;
  orderStatus?: OrderStatus;
  version: number;
}

export interface CreateLineInput {
  vendorEsd?: string;
  vendorEta?: string;
  aog?: boolean;
  notes?: string;
}
