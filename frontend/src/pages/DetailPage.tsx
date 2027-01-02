import dayjs from 'dayjs'
import { etaState } from '../eta'
import useToday from '../hooks/useToday'
import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import type { POFull, POLineItem } from '../types/po'
import api from '../hooks/useAPI'
import StatusBadge from '../components/StatusBadge'
import FollowUpBadge from '../components/FollowUpBadge'
import POForm from '../components/POForm'
import LineItemForm from '../components/LineItemForm'

type Modal =
  | { type: 'edit-po' }
  | { type: 'add-line' }
  | { type: 'edit-line'; line: POLineItem }
  | null

export default function DetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [data, setData] = useState<POFull | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const today = useToday()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [modal, setModal] = useState<Modal>(null)

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError('')
    try {
      const res = await api.get<POFull>(`/pos/${id}`)
      setData(res.data)
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { void load() }, [load])

  async function toggle(line: POLineItem, field: 'received' | 'aog', checked: boolean) {
    if (saving) return
    setSaving(true)
    setSaveError('')
    try {
      const change = field === 'aog' ? { aog: checked } : checked
        ? { lineStatus: 'RECEIVED' } : { lineStatus: 'OPEN', restorePrevious: true }
      await api.patch('/pos/' + encodeURIComponent(id!) + '/lines/' + line.lineId,
        { ...change, version: line.version })
      await load()
    } catch (err) {
      setSaveError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  function closeModal() {
    setModal(null)
    void load()
  }

  if (loading) return <div className="page loading">Loading…</div>
  if (error) return <div className="page"><div className="alert alert-error">{error}</div></div>
  if (!data) return null

  const { header, lines, shipments, receipts } = data
  const linesLocked = saving || ['CANCELLED', 'CLOSED'].includes(header.orderStatus)

  return (
    <div className="page">
      <a className="back-link" onClick={() => navigate(-1)} style={{ cursor: 'pointer' }}>← Back to list</a>

      {/* PO Header */}
      <div className="detail-section">
        <h3 style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>PO {header.ourPoNumber}</span>
          <button onClick={() => setModal({ type: 'edit-po' })}>Edit</button>
        </h3>
        <div className="field-grid">
          <Field label="PO#" value={header.ourPoNumber} />
          <Field label="PO Date" value={header.poIssuedDate} />
          <Field label="Buyer" value={header.buyer} />
          <Field label="Order Status" value={<StatusBadge status={header.orderStatus} />} />
          <Field label="OA Status" value={<StatusBadge status={header.oaStatus} isOA />} />
          <Field label="OA Expected" value={header.oaExpectedDate} />
          <Field label="OA Received" value={header.oaReceiptDate} />
          <Field label="ESD" value={header.vendorEsd} />
          <Field label="ETA" value={header.vendorEta} />
          <Field label="Follow-up" value={<FollowUpBadge date={header.nextFollowUpDate} />} />
        </div>
        {header.notes && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', marginTop: 10, fontSize: 13, color: '#555' }}>📝 {header.notes}</p>}
      </div>

      {/* Line Items */}
      <div className="detail-section">
        <h3 style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Line Items ({lines.length})</span>
          <button disabled={linesLocked} className="primary" onClick={() => setModal({ type: 'add-line' })}>+ Add Line</button>
        </h3>

        {saveError && <div role="alert" className="alert alert-error">{saveError}</div>}
        {lines.length === 0 ? (
          <div className="empty">Add a numbered line to track its status and notes.</div>
        ) : (
          <table className="po-table">
            <thead>
              <tr>
                <th>Line#</th><th>AOG</th><th>Notes</th><th>ESD</th><th>ETA</th><th>Status</th><th>Received</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {lines.map(line => {
                const state = etaState(line, header.vendorEta, today)
                return (
                <tr key={line.lineId}>
                  <td><strong>{line.lineId}</strong></td>
                  <td><label className="inline-check">
                    <input type="checkbox" aria-label={'AOG line ' + line.lineId}
                      checked={!!line.aog} disabled={linesLocked}
                      onChange={e => toggle(line, 'aog', e.target.checked)} />
                    {line.aog && <span className="badge aog">AOG</span>}
                  </label></td>
                  <td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', width: '25%' }}>{line.notes || '—'}</td>
                  <td>{line.vendorEsd || header.vendorEsd || '—'}</td>
                  <td>{line.vendorEta || header.vendorEta || '—'}
                    {state && state.kind !== 'future' && <div><span className={'badge eta-' + state.kind}>{state.label}</span></div>}
                  </td>
                  <td><StatusBadge status={line.lineStatus} /></td>
                  <td><label className="inline-check">
                    <input type="checkbox" aria-label={'Received line ' + line.lineId}
                      checked={line.lineStatus === 'RECEIVED'} disabled={linesLocked || line.lineStatus === 'CANCELLED'}
                      onChange={e => toggle(line, 'received', e.target.checked)} />
                    {line.receivedAt && dayjs(line.receivedAt).format('YYYY-MM-DD')}
                  </label></td>
                  <td><button disabled={linesLocked} aria-label={'Edit line ' + line.lineId}
                    onClick={() => setModal({ type: 'edit-line', line })}>Edit</button></td>
                </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Shipment / Receipt history */}
      {(shipments.length > 0 || receipts.length > 0) && (
        <div className="detail-section">
          <h3>Shipment & Receipt History</h3>
          <table className="po-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Line</th>
                <th>Date</th>
                <th>Tracking / Ref</th>
                <th>Notes</th>
                <th>Recorded</th>
              </tr>
            </thead>
            <tbody>
              {[...shipments.map((s) => ({ ...s, type: 'Shipment' as const })),
                ...receipts.map((r) => ({ ...r, type: 'Receipt' as const }))]
                .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
                .map((ev) => (
                  <tr key={ev.eventId}>
                    <td>
                      <span style={{ color: ev.type === 'Shipment' ? '#0055aa' : '#155724' }}>
                        {ev.type}
                      </span>
                    </td>
                    <td>{ev.lineId}</td>
                    <td>{'shipDate' in ev ? ev.shipDate : ev.recvDate}</td>
                    <td>{'trackingNumber' in ev ? (ev.trackingNumber ?? ev.referenceNumber ?? '—') : (ev.referenceNumber ?? '—')}</td>
                    <td>{ev.notes ?? '—'}</td>
                    <td style={{ fontSize: 11, color: '#888' }}>{ev.recordedAt.slice(0, 16).replace('T', ' ')}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modals */}
      {modal && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setModal(null)}>
          <div className="modal">
            {modal.type === 'edit-po' && (
              <POForm
                initial={header}
                onSaved={() => closeModal()}
                onCancel={() => setModal(null)}
              />
            )}
            {modal.type !== 'edit-po' && (
              <LineItemForm
                poId={id!}
                line={modal.type === 'edit-line' ? modal.line : undefined}
                next={Math.max(0, ...lines.map(line => Number(line.lineId))) + 1}
                onSaved={closeModal}
                onCancel={() => setModal(null)}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Field({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="field-item">
      <label>{label}</label>
      <div className="value">{value ?? <span style={{ color: '#aaa' }}>—</span>}</div>
    </div>
  )
}
