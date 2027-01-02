import { etaState, type TrackingLine } from './eta.ts'
import type { POHeader } from './types/po'

export type Order = POHeader & { tracking: TrackingLine[] }
export const cards = [
  ['aog', 'AOG'], ['oa', 'OA Overdue'], ['late', 'Delivery Overdue'],
  ['today', 'Due Today'], ['open', 'Open POs'],
] as const

// Exclude the issue date and count weekdays through the local calendar date.
export function weekdays(start: string, today: string) {
  const days = Math.floor((Date.parse(today) - Date.parse(start)) / 86400000)
  if (!Number.isFinite(days) || days <= 0) return 0
  let count = Math.floor(days / 7) * 5
  const first = new Date(start).getUTCDay()
  for (let i = 1; i <= days % 7; i++) {
    const day = (first + i) % 7
    if (day !== 0 && day !== 6) count++
  }
  return count
}

export function summarize(po: Order, today: string) {
  const lines = po.tracking.filter(l => l.lineStatus !== 'CANCELLED')
  const received = lines.filter(l => l.lineStatus === 'RECEIVED').length
  const cancelled = po.orderStatus === 'CANCELLED' || (po.tracking.length > 0 && !lines.length)
  const open = !cancelled && !['CLOSED', 'RECEIVED'].includes(po.orderStatus)
    && (!lines.length || received < lines.length)
  const pending = open ? (po.tracking.length ? lines : [{ lineId: '', lineStatus: po.orderStatus }])
    .filter(l => !['RECEIVED', 'CLOSED'].includes(l.lineStatus)) : []
  const dates = pending.map(l => etaState(l, po.vendorEta, today)?.eta || '').filter(Boolean).sort()
  const eta = dates[0] || ''
  const age = weekdays(po.poIssuedDate, today)
  const flags = {
    aog: pending.some(l => l.aog),
    oa: open && po.oaStatus === 'PENDING' && age > 3,
    late: !!eta && eta < today,
    today: dates.includes(today),
    open,
  }
  const rank = flags.aog ? 0 : flags.late ? 1 : flags.oa ? 2 : flags.today ? 3 : open ? 4 : 5
  return { po, flags, rank, age, eta, received, total: lines.length, cancelled }
}

export function priority(a: ReturnType<typeof summarize>, b: ReturnType<typeof summarize>) {
  return a.rank - b.rank || (a.eta || '9999').localeCompare(b.eta || '9999')
    || a.po.ourPoNumber.localeCompare(b.po.ourPoNumber)
}
