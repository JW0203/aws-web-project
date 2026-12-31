import { etaState, type TrackingLine } from '../eta'
import useToday from '../hooks/useToday'
import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import type { POHeader } from '../types/po'
import api from '../hooks/useAPI'
import StatusBadge from '../components/StatusBadge'
import FollowUpBadge from '../components/FollowUpBadge'
import POForm from '../components/POForm'

type Order = POHeader & { tracking?: TrackingLine[] }

function alerts(po: Order, today: string) {
  if (['CLOSED', 'CANCELLED'].includes(po.orderStatus)) return []
  const lines = po.tracking?.length ? po.tracking : [{ lineId: '', lineStatus: po.orderStatus }]
  return lines.flatMap((line: TrackingLine) => {
    const state = etaState(line, po.vendorEta, today)
    return state ? [{ ...state, lineId: line.lineId, aog: line.aog }] : []
  }).sort((a, b) => (a.eta || '9999').localeCompare(b.eta || '9999'))
}

const STATUS_OPTIONS = [
  '', 'OPEN', 'PARTIALLY_SHIPPED', 'SHIPPED',
  'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED',
]

export default function ListPage() {
  const today = useToday()
  const [focus, setFocus] = useState('')
  const navigate = useNavigate()
  const [pos, setPOs] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [showNew, setShowNew] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params: Record<string, string> = { tracking: '1' }
      if (statusFilter) params['status'] = statusFilter
      if (search.trim()) params['search'] = search.trim()
      const res = await api.get<{ items: Order[] }>('/pos', { params })
      setPOs(res.data.items ?? [])
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter])

  useEffect(() => { void load() }, [load])

  const visible = pos.map(po => ({ po, pending: alerts(po, today) }))
    .filter(({ pending }) => !focus || pending.some(a => focus === 'aog' ? a.aog : a.kind === focus))

  function handleCreated(po: POHeader) {
    setShowNew(false)
    navigate(`/po/${po.ourPoNumber}`)
  }

  return (
    <div className="page">
      <div className="toolbar">
        <input
          type="text"
          placeholder="Search PO#…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void load()}
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{s || 'All Statuses'}</option>
          ))}
        </select>
        <select aria-label="Receipt alerts" value={focus} onChange={e => setFocus(e.target.value)}>
          <option value="">All alerts</option>
          <option value="aog">AOG pending</option>
          <option value="late">Overdue</option>
          <option value="today">Due today</option>
          <option value="missing">ETA required</option>
        </select>
        <button onClick={() => void load()}>Search</button>
        <button className="primary" onClick={() => setShowNew(true)}>+ New PO</button>
        <span style={{ marginLeft: 'auto', color: '#666', fontSize: 12 }}>
          {!loading && `${visible.length} POs`}
        </span>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading && <div className="loading">Loading…</div>}

      {!loading && !error && (
        <table className="po-table">
          <thead>
            <tr>
              <th>PO#</th>
              <th>PO Date</th>
              <th>OA Status</th>
              <th>ESD</th>
              <th>Pending ETA</th>
              <th>Follow-up</th>
              <th>Order Status</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={8} className="empty">No purchase orders found.</td>
              </tr>
            ) : (
              visible.map(({ po, pending }) => (
                <tr key={po.ourPoNumber} className="clickable" onClick={() => navigate(`/po/${po.ourPoNumber}`)}>
                  <td><strong>{po.ourPoNumber}</strong></td>
                  <td>{po.poIssuedDate}</td>
                  <td><StatusBadge status={po.oaStatus} isOA /></td>
                  <td>{po.vendorEsd ?? '—'}</td>
                  <td>
                    {!po.tracking ? 'Restart backend' : pending.length === 0 ? '—' : pending.map(a => (
                      <div className="eta-line" key={a.lineId}>
                        {a.lineId && <strong>#{a.lineId}</strong>}
                        {a.aog && <span className="badge aog">AOG</span>}
                        <span title={a.eta} className={'badge eta-' + a.kind}>{a.label}</span>
                      </div>
                    ))}
                  </td>
                  <td><FollowUpBadge date={po.nextFollowUpDate} /></td>
                  <td><StatusBadge status={po.orderStatus} /></td>
                  <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {po.notes ?? ''}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      )}

      {showNew && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setShowNew(false)}>
          <div className="modal">
            <POForm onSaved={handleCreated} onCancel={() => setShowNew(false)} />
          </div>
        </div>
      )}
    </div>
  )
}
