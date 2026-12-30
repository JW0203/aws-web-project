import { useState } from 'react'
import type { RecordShipmentInput, RecordReceiptInput } from '../types/po'
import api from '../hooks/useAPI'

interface Props {
  poId: string
  lineId: string
  mode: 'shipment' | 'receipt'
  remainingQty: number
  uom: string
  onSaved: () => void
  onCancel: () => void
}

export default function ShipmentForm({ poId, lineId, mode, remainingQty, uom, onSaved, onCancel }: Props) {
  const today = new Date().toISOString().slice(0, 10)
  const [qty, setQty] = useState('')
  const [date, setDate] = useState(today)
  const [trackingNumber, setTrackingNumber] = useState('')
  const [referenceNumber, setReferenceNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [warning, setWarning] = useState('')

  const isShipment = mode === 'shipment'
  const dateLabel = isShipment ? 'Ship Date' : 'Receipt Date'
  const qtyLabel = isShipment ? 'Ship QTY' : 'Receipt QTY'
  const endpoint = isShipment
    ? `/pos/${poId}/lines/${lineId}/shipments`
    : `/pos/${poId}/lines/${lineId}/receipts`

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const qtyNum = parseFloat(qty)
    if (!qty || isNaN(qtyNum) || qtyNum <= 0) {
      setError(`${qtyLabel} must be a positive number.`)
      return
    }
    setSaving(true)
    setError('')
    setWarning('')
    try {
      const payload = isShipment
        ? { shipQty: qtyNum, shipDate: date, trackingNumber: trackingNumber || undefined, referenceNumber: referenceNumber || undefined, notes: notes || undefined } as RecordShipmentInput
        : { recvQty: qtyNum, recvDate: date, referenceNumber: referenceNumber || undefined, notes: notes || undefined } as RecordReceiptInput

      const res = await api.post<{ warning?: string }>(endpoint, payload)
      if (res.data.warning) {
        setWarning(res.data.warning)
        // Still saved — close after a short delay
        setTimeout(onSaved, 1800)
      } else {
        onSaved()
      }
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="modal-title">{isShipment ? 'Record Shipment' : 'Record Receipt'}</div>
      <p style={{ fontSize: 12, color: '#666', marginBottom: 12 }}>
        Remaining {isShipment ? 'to Ship' : 'to Receive'}: <strong>{remainingQty} {uom}</strong>
      </p>

      {error && <div className="alert alert-error">{error}</div>}
      {warning && <div className="alert alert-warning">{warning}</div>}

      <div className="form-row-inline">
        <div className="form-row">
          <label>{qtyLabel} *</label>
          <input type="number" step="any" min="0.001" value={qty}
            onChange={(e) => setQty(e.target.value)} placeholder={`max ${remainingQty}`} />
        </div>
        <div className="form-row">
          <label>{dateLabel} *</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      {isShipment && (
        <div className="form-row">
          <label>Tracking Number</label>
          <input value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} />
        </div>
      )}

      <div className="form-row">
        <label>Reference Number</label>
        <input value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} />
      </div>

      <div className="form-row">
        <label>Notes</label>
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>

      <div className="modal-actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  )
}
