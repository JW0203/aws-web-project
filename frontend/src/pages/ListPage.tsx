import { useState, useEffect, useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import useToday from '../hooks/useToday'
import api from '../hooks/useAPI'
import POForm from '../components/POForm'
import { cards, priority, summarize, type Order } from '../dashboard'
import './dashboard.css'

type Filter = typeof cards[number][0] | ''
const short = (date: string) => date.slice(5).replace('-', '/')

export default function ListPage() {
  const today = useToday()
  const navigate = useNavigate()
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('')
  const [status, setStatus] = useState('')
  const [completed, setCompleted] = useState(false)
  const [showNew, setShowNew] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get<{ items: Order[] }>('/pos', { params: { tracking: '1' } })
      if (data.items.some(po => !Array.isArray(po.tracking))) throw new Error('Restart the backend to load line tracking.')
      setOrders(data.items)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const rows = orders.map(po => summarize(po, today))
  const visible = rows.filter(r => {
    if (!r.po.ourPoNumber.toLowerCase().includes(search.trim().toLowerCase())) return false
    if (filter && !r.flags[filter]) return false
    if (status === 'missing') return r.flags.open && !r.eta
    if (status) return r.po.orderStatus === status
    return !r.cancelled && (completed || r.flags.open)
  }).sort(priority)

  return (
    <main className="dashboard">
      <div className="dash-heading">
        <h2>Purchase orders</h2>
        <button className="primary" onClick={() => setShowNew(true)}>+ New PO</button>
      </div>
      <section className="metrics" aria-label="Open order filters">
        {cards.map(([key, label]) => (
          <button key={key} className={'metric ' + key} aria-pressed={filter === key}
            onClick={() => { setFilter(filter === key ? '' : key); setStatus(''); setSearch('') }}>
            <span>{label}</span>
            <strong>{loading || error ? '—' : rows.filter(r => r.flags[key]).length}</strong>
          </button>
        ))}
      </section>
      <section className="orders-panel">
        <div className="dash-tools">
          <input type="search" aria-label="Search PO number" placeholder="Search PO#" value={search}
            onChange={e => setSearch(e.target.value)} />
          <select aria-label="Order filter" value={status} onChange={e => { setStatus(e.target.value); setFilter('') }}>
            <option value="">All statuses</option>
            <option value="missing">No ETA</option>
            {['OPEN','PARTIALLY_SHIPPED','SHIPPED','PARTIALLY_RECEIVED','RECEIVED','CLOSED','CANCELLED'].map(s =>
              <option key={s} value={s}>{s.replace(/_/g, ' ').toLowerCase()}</option>)}
          </select>
          <label className="inline-check"><input type="checkbox" checked={completed}
            onChange={e => { setCompleted(e.target.checked); setFilter(''); setStatus('') }} />Show Completed</label>
          <span aria-live="polite">{!loading && !error && visible.length + ' POs'}</span>
          <button disabled={loading} onClick={() => void load()}>Refresh</button>
        </div>
        {error ? <div className="alert alert-error">{error}</div> : loading ? <div className="loading">Loading…</div> :
          <div className="orders-scroll">
            <table className="orders">
              <thead><tr>{['AOG', 'PO#', 'PO Date', 'OA Received', 'ETA', 'Received', 'Notes'].map(h =>
                <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>
                {!visible.length && <tr><td colSpan={7} className="empty">No matching purchase orders.</td></tr>}
                {visible.map(({ po, flags, age, eta, received, total, cancelled }) => {
                  const path = '/po/' + encodeURIComponent(po.ourPoNumber)
                  const delay = (Date.parse(today) - Date.parse(eta)) / 86400000
                  return <tr key={po.ourPoNumber} onClick={() => navigate(path)}>
                    <td>{flags.aog && <span className="badge aog">AOG</span>}</td>
                    <td><Link to={path} onClick={e => e.stopPropagation()}>{po.ourPoNumber}</Link></td>
                    <td>{po.poIssuedDate}</td>
                    <td>{po.oaStatus === 'RECEIVED' ? <span className="done" title={po.oaReceiptDate}>✓ Received</span>
                      : po.oaStatus === 'NOT_REQUIRED' ? 'N/A'
                      : <span className={flags.oa ? 'warning' : ''} title="Weekdays since PO date">Pending {age}d</span>}</td>
                    <td>{!flags.open ? '—' : !eta ? 'No ETA' :
                      <span title={eta} className={flags.late ? 'overdue' : flags.today ? 'due' : ''}>
                        {short(eta)} {flags.late ? '(+' + delay + 'd)' : flags.today ? 'Today' : ''}
                        {flags.late && flags.today && ' · Today'}
                      </span>}</td>
                    <td>{cancelled ? 'Cancelled' : po.orderStatus === 'CLOSED' ? 'Closed' :
                      total ? <div className="receipt">{received}/{total}
                        <progress aria-label="Lines received" value={received} max={total} /></div>
                        : flags.open ? 'No lines' : 'Completed'}</td>
                    <td className="po-notes" title={po.notes}>{po.notes || '—'}</td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>}
      </section>
      {showNew && <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setShowNew(false)}>
        <div className="modal"><POForm onSaved={po => navigate('/po/' + encodeURIComponent(po.ourPoNumber))}
          onCancel={() => setShowNew(false)} /></div>
      </div>}
    </main>
  )
}
