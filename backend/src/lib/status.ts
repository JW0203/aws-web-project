import type { LineSummary } from '../types';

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

export function deriveLineStatus(s: LineSummary): LineStatus {
  const { effectiveOrderedQty, shippedQty, receivedQty } = s;
  if (effectiveOrderedQty <= 0) return 'CANCELLED';
  if (receivedQty >= effectiveOrderedQty) return 'RECEIVED';
  if (receivedQty > 0) return 'PARTIALLY_RECEIVED';
  if (shippedQty >= effectiveOrderedQty) return 'SHIPPED';
  if (shippedQty > 0) return 'PARTIALLY_SHIPPED';
  return 'OPEN';
}

// Derives the PO-level order status from all active line summaries.
// If there are no lines (header-only), returns the existing stored status unchanged.
export function deriveOrderStatus(
  lineSummaries: LineSummary[],
  existingStatus: OrderStatus
): OrderStatus {
  if (lineSummaries.length === 0) return existingStatus;

  const statuses = lineSummaries.map(deriveLineStatus);
  const allReceived = statuses.every((s) => s === 'RECEIVED' || s === 'CANCELLED');
  const allShipped = statuses.every((s) => s === 'SHIPPED' || s === 'RECEIVED' || s === 'CANCELLED');
  const anyReceived = statuses.some((s) => s === 'RECEIVED' || s === 'PARTIALLY_RECEIVED');
  const anyShipped = statuses.some((s) =>
    s === 'SHIPPED' || s === 'PARTIALLY_SHIPPED' || s === 'RECEIVED' || s === 'PARTIALLY_RECEIVED'
  );

  if (allReceived) return 'RECEIVED';
  if (anyReceived) return 'PARTIALLY_RECEIVED';
  if (allShipped) return 'SHIPPED';
  if (anyShipped) return 'PARTIALLY_SHIPPED';
  return 'OPEN';
}
