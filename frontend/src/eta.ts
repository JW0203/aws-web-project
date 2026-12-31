export type TrackingLine = { lineId: string; vendorEta?: string; lineStatus: string; aog?: boolean }

export function etaState(line: TrackingLine, fallback: string | undefined, today: string) {
  const eta = line.vendorEta || fallback
  if (['RECEIVED', 'CANCELLED', 'CLOSED'].includes(line.lineStatus)) return null
  if (!eta) return { kind: 'missing', label: 'ETA required', eta: '' }
  // Compare calendar days, independent of daylight-saving transitions.
  const days = (Date.parse(today) - Date.parse(eta)) / 86400000
  if (!Number.isFinite(days)) return { kind: 'missing', label: 'Check ETA', eta: '' }
  if (days > 0) return { kind: 'late', label: days + (days === 1 ? ' day overdue' : ' days overdue'), eta }
  if (days === 0) return { kind: 'today', label: 'Due today', eta }
  return { kind: 'future', label: eta, eta }
}
