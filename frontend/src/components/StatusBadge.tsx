import type { OrderStatus, OAStatus, LineStatus } from '../types/po'

type AnyStatus = OrderStatus | OAStatus | LineStatus

const LABELS: Record<string, string> = {
  OPEN: 'Open',
  PARTIALLY_SHIPPED: 'Part. Shipped',
  SHIPPED: 'Shipped',
  PARTIALLY_RECEIVED: 'Part. Received',
  RECEIVED: 'Received',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  PENDING: 'Pending OA',
  'RECEIVED-OA': 'OA Received',
  NOT_REQUIRED: 'OA N/A',
}

const CLASS_MAP: Record<string, string> = {
  OPEN: 'badge badge-open',
  PARTIALLY_SHIPPED: 'badge badge-partially_shipped',
  SHIPPED: 'badge badge-shipped',
  PARTIALLY_RECEIVED: 'badge badge-partially_received',
  RECEIVED: 'badge badge-received',
  CLOSED: 'badge badge-closed',
  CANCELLED: 'badge badge-cancelled',
  PENDING: 'badge badge-pending',
  NOT_REQUIRED: 'badge badge-not_required',
}

interface Props {
  status: AnyStatus
  isOA?: boolean
}

export default function StatusBadge({ status, isOA }: Props) {
  const key = isOA && status === 'RECEIVED' ? 'RECEIVED-OA' : status
  const label = LABELS[key] ?? status
  const cls = CLASS_MAP[status] ?? 'badge'
  return <span className={cls}>{label}</span>
}
