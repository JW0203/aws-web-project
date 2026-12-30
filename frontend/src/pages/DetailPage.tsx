import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import type { POFull, POLineItem } from '../types/po'
import api from '../hooks/useAPI'
import StatusBadge from '../components/StatusBadge'
import FollowUpBadge from '../components/FollowUpBadge'
import POForm from '../components/POForm'
import LineItemForm from '../components/LineItemForm'
import ShipmentForm from '../components/ShipmentForm'

type Modal =
  | { type: 'edit-po' }
  | { type: 'add-line' }
  | { type: 'shipment' | 'receipt'; line: POLineItem }
  | null

export default function DetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [data, setData] = useState<POFull | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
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

  function closeModal() {
    setModal(null)
    void load()
  }

  if (loading) return <div className="page loading">Loading…</div>
  if (error) return <div className="page"><div className="alert alert-error">{error}</div></div>
  if (!data) return null

  const { header, lines, shipments, receipts } = data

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
          <Field label="Our PO#" value={header.ourPoNumber} />
          <Field label="Customer PO#" value={header.customerPoNumber} />
          <Field label="Vendor" value={header.vendor} />
          <Field label="PO Date" value={header.poIssuedDate} />
          <Field label="Buyer" value={header.buyer} />
          <Field label="Order Status" value={<StatusBadge status={header.orderStatus} />} />
          <Field label="OA Status" value={<StatusBadge status={header.oaStatus} isOA />} />
          <Field label="OA Expected" value={header.oaExpectedDate} />
          <Field label="OA Received" value={header.oaReceiptDate} />
          <Field label="Vendor ESD" value={header.vendorEsd} />
          <Field label="Vendor ETA" value={header.vendorEta} />
          <Field label="Follow-up" value={<FollowUpBadge date={header.nextFollowUpDate} />} />
        </div>
        {header.notes && <p style={{ marginTop: 10, fontSize: 13, color: '#555' }}>📝 {header.notes}</p>}
      </div>

      {/* Line Items */}
      <div className="detail-section">
        <h3 style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Line Items ({lines.length})</span>
          <button className="primary" onClick={() => setModal({ type: 'add-line' })}>+ Add Line</button>
        </h3>

        {lines.length === 0 ? (
          <div className="empty">No line items. Add a line to start tracking quantities.</div>
        ) : (
          <table className="po-table">
            <thead>
              <tr>
                <th>Line</th>
                <th>Part Number</th>
                <th>Description</th>
                <th>UOM</th>
                <th className="qty-cell">Ordered</th>
                <th className="qty-cell">Shipped</th>
                <th className="qty-cell">Received</th>
                <th className="qty-cell">Rem. Ship</th>
                <th className="qty-cell">Rem. Recv</th>
                <th>ESD</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const remShip = line.remainingToShip ?? 0
                const remRecv = line.remainingToReceive ?? 0
                return (
                  <tr key={line.lineId}>
                    <td>{line.lineId}</td>
                    <td><strong>{line.partNumber}</strong></td>
                    <td>{line.partDescription ?? '—'}</td>
                    <td>{line.uom}</td>
                    <td className="qty-cell">{line.orderedQty}</td>
                    <td className="qty-cell">{line.shippedQty ?? 0}</td>
                    <td className="qty-cell">{line.receivedQty ?? 0}</td>
                    <td className={`qty-cell ${remShip > 0 ? 'qty-remaining' : 'qty-zero'}`}>{remShip}</td>
                    <td className={`qty-cell ${remRecv > 0 ? 'qty-remaining' : 'qty-zero'}`}>{remRecv}</td>
                    <td>{line.vendorEsd ?? header.vendorEsd ?? '—'}</td>
                    <td><StatusBadge status={line.lineStatus} /></td>
                    <td>
                      <button
                        style={{ marginRight: 4 }}
                        disabled={remShip <= 0}
                        onClick={() => setModal({ type: 'shipment', line })}
                      >Ship</button>
                      <button
                        disabled={remRecv <= 0}
                        onClick={() => setModal({ type: 'receipt', line })}
                      >Recv</button>
                    </td>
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
                <th className="qty-cell">QTY</th>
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
                    <td className="qty-cell">{'shipQty' in ev ? ev.shipQty : ev.recvQty}</td>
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
            {modal.type === 'add-line' && (
              <LineItemForm
                poId={id!}
                onSaved={() => closeModal()}
                onCancel={() => setModal(null)}
              />
            )}
            {(modal.type === 'shipment' || modal.type === 'receipt') && (
              <ShipmentForm
                poId={id!}
                lineId={modal.line.lineId}
                mode={modal.type}
                remainingQty={modal.type === 'shipment'
                  ? (modal.line.remainingToShip ?? 0)
                  : (modal.line.remainingToReceive ?? 0)}
                uom={modal.line.uom}
                onSaved={() => closeModal()}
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
