import { useState } from 'react'
import type { CreateLineInput } from '../types/po'
import api from '../hooks/useAPI'

interface Props {
  poId: string
  onSaved: () => void
  onCancel: () => void
}

export default function LineItemForm({ poId, onSaved, onCancel }: Props) {
  const [form, setForm] = useState<CreateLineInput>({
    partNumber: '',
    orderedQty: 1,
    uom: 'EA',
    partDescription: '',
    vendorEsd: '',
    vendorEta: '',
    customerDueDate: '',
    notes: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function set(field: keyof CreateLineInput, value: string | number) {
    setForm((f) => ({ ...f, [field]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.partNumber.trim() || !form.uom.trim()) {
      setError('Part Number and UOM are required.')
      return
    }
    if (form.orderedQty <= 0) {
      setError('Ordered QTY must be greater than 0.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const payload: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(form)) {
        if (v !== '' && v !== undefined) payload[k] = v
      }
      await api.post(`/pos/${poId}/lines`, payload)
      onSaved()
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="modal-title">Add Line Item</div>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="form-row-inline">
        <div className="form-row" style={{ flex: 2 }}>
          <label>Part Number *</label>
          <input value={form.partNumber} onChange={(e) => set('partNumber', e.target.value)} placeholder="MS21042-3" />
        </div>
        <div className="form-row">
          <label>Ordered QTY *</label>
          <input type="number" min={1} value={form.orderedQty}
            onChange={(e) => set('orderedQty', parseFloat(e.target.value))} />
        </div>
        <div className="form-row">
          <label>UOM *</label>
          <input value={form.uom} onChange={(e) => set('uom', e.target.value)} placeholder="EA" style={{ width: '70px' }} />
        </div>
      </div>

      <div className="form-row">
        <label>Description</label>
        <input value={form.partDescription ?? ''} onChange={(e) => set('partDescription', e.target.value)} />
      </div>

      <div className="form-row-inline">
        <div className="form-row">
          <label>Vendor ESD</label>
          <input type="date" value={form.vendorEsd ?? ''} onChange={(e) => set('vendorEsd', e.target.value)} />
        </div>
        <div className="form-row">
          <label>Vendor ETA</label>
          <input type="date" value={form.vendorEta ?? ''} onChange={(e) => set('vendorEta', e.target.value)} />
        </div>
        <div className="form-row">
          <label>Customer Due Date</label>
          <input type="date" value={form.customerDueDate ?? ''} onChange={(e) => set('customerDueDate', e.target.value)} />
        </div>
      </div>

      <div className="form-row">
        <label>Notes</label>
        <textarea rows={2} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
      </div>

      <div className="modal-actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : 'Add Line'}
        </button>
      </div>
    </form>
  )
}
