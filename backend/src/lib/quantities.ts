import type { LineSummary, ShipmentEventRecord, ReceiptEventRecord } from '../types';

export function computeLineSummary(
  orderedQty: number,
  cancelledQty: number,
  shipments: ShipmentEventRecord[],
  receipts: ReceiptEventRecord[]
): LineSummary {
  const shippedQty = shipments
    .filter((s) => !s.cancelled)
    .reduce((sum, s) => sum + s.shipQty, 0);

  const receivedQty = receipts
    .filter((r) => !r.cancelled)
    .reduce((sum, r) => sum + r.recvQty, 0);

  const effectiveOrderedQty = orderedQty - cancelledQty;
  const remainingToShip = Math.max(0, effectiveOrderedQty - shippedQty);
  const remainingToReceive = Math.max(0, effectiveOrderedQty - receivedQty);

  return { shippedQty, receivedQty, effectiveOrderedQty, remainingToShip, remainingToReceive };
}
