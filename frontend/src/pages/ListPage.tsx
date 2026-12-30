import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import type { POHeader } from '../types/po'
import api from '../hooks/useAPI'
import StatusBadge from '../components/StatusBadge'
import FollowUpBadge from '../components/FollowUpBadge'
import POForm from '../components/POForm'

const STATUS_OPTIONS = [
  '', 'OPEN', 'PARTIALLY_SHIPPED', 'SHIPPED',
  'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED',
]

export default function ListPage() {
  const navigate = useNavigate()
  const [pos, setPOs] = useState<POHeader[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [showNew, setShowNew] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params: Record<string, string> = {}
      if (statusFilter) params['status'] = statusFilter
      if (search.trim()) params['search'] = search.trim()
      const res = await api.get<{ items: POHeader[] }>('/pos', { params })
      setPOs(res.data.items ?? [])
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter])

  useEffect(() => { void load() }, [load])

  function handleCreated(po: POHeader) {
    setShowNew(false)
    navigate(`/po/${po.ourPoNumber}`)
  }

  return (
    <div className="page">
      <div className="toolbar">
        <input
          type="text"
          placeholder="Search PO#, vendor, customer PO#…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void load()}
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{s || 'All Statuses'}</option>
          ))}
        </select>
        <button onClick={() => void load()}>Search</button>
        <button className="primary" onClick={() => setShowNew(true)}>+ New PO</button>
        <span style={{ marginLeft: 'auto', color: '#666', fontSize: 12 }}>
          {!loading && `${pos.length} POs`}
        </span>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading && <div className="loading">Loading…</div>}

      {!loading && !error && (
        <table className="po-table">
          <thead>
            <tr>
              <th>Our PO#</th>
              <th>Customer PO#</th>
              <th>Vendor</th>
              <th>PO Date</th>
              <th>OA Status</th>
              <th>Vendor ESD</th>
              <th>Follow-up</th>
              <th>Order Status</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {pos.length === 0 ? (
              <tr>
                <td colSpan={9} className="empty">No purchase orders found.</td>
              </tr>
            ) : (
              pos.map((po) => (
                <tr key={po.ourPoNumber} className="clickable" onClick={() => navigate(`/po/${po.ourPoNumber}`)}>
                  <td><strong>{po.ourPoNumber}</strong></td>
                  <td>{po.customerPoNumber ?? '—'}</td>
                  <td>{po.vendor}</td>
                  <td>{po.poIssuedDate}</td>
                  <td><StatusBadge status={po.oaStatus} isOA /></td>
                  <td>{po.vendorEsd ?? '—'}</td>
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
