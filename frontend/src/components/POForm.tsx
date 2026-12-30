import { useState } from 'react'
import type { CreatePOInput, POHeader, UpdatePOInput } from '../types/po'
import api from '../hooks/useAPI'

interface Props {
  initial?: POHeader
  onSaved: (po: POHeader) => void
  onCancel: () => void
}

const EMPTY: CreatePOInput = {
  ourPoNumber: '',
  vendor: '',
  poIssuedDate: new Date().toISOString().slice(0, 10),
  customerPoNumber: '',
  oaExpectedDate: '',
  vendorEsd: '',
  vendorEta: '',
  nextFollowUpDate: '',
  buyer: '',
  notes: '',
}

export default function POForm({ initial, onSaved, onCancel }: Props) {
  const isEdit = !!initial
  const [form, setForm] = useState<CreatePOInput>(
    initial
      ? {
          ourPoNumber: initial.ourPoNumber,
          vendor: initial.vendor,
          poIssuedDate: initial.poIssuedDate,
          customerPoNumber: initial.customerPoNumber ?? '',
          oaExpectedDate: initial.oaExpectedDate ?? '',
          vendorEsd: initial.vendorEsd ?? '',
          vendorEta: initial.vendorEta ?? '',
          nextFollowUpDate: initial.nextFollowUpDate ?? '',
          buyer: initial.buyer ?? '',
          notes: initial.notes ?? '',
        }
      : EMPTY
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function set(field: keyof CreatePOInput, value: string) {
    setForm((f) => ({ ...f, [field]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.ourPoNumber.trim() || !form.vendor.trim() || !form.poIssuedDate) {
      setError('Our PO#, Vendor, and PO Date are required.')
      return
    }
    setSaving(true)
    setError('')
    try {
      // Strip empty optional strings to undefined
      const payload: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(form)) {
        if (v !== '' && v !== undefined) payload[k] = v
      }

      let res
      if (isEdit) {
        const updatePayload: UpdatePOInput = { ...payload as Partial<CreatePOInput>, version: initial!.version }
        res = await api.patch<POHeader>(`/pos/${initial!.ourPoNumber}`, updatePayload)
      } else {
        res = await api.post<POHeader>('/pos', payload)
      }
      onSaved(res.data)
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="modal-title">{isEdit ? 'Edit Purchase Order' : 'New Purchase Order'}</div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="form-row-inline">
        <div className="form-row">
          <label>Our PO# *</label>
          <input value={form.ourPoNumber} onChange={(e) => set('ourPoNumber', e.target.value)}
            disabled={isEdit} placeholder="2024-00123" />
        </div>
        <div className="form-row">
          <label>Customer PO#</label>
          <input value={form.customerPoNumber ?? ''} onChange={(e) => set('customerPoNumber', e.target.value)} placeholder="CPO-9981" />
        </div>
      </div>

      <div className="form-row">
        <label>Vendor *</label>
        <input value={form.vendor} onChange={(e) => set('vendor', e.target.value)} placeholder="Supplier name" />
      </div>

      <div className="form-row-inline">
        <div className="form-row">
          <label>PO Date *</label>
          <input type="date" value={form.poIssuedDate} onChange={(e) => set('poIssuedDate', e.target.value)} />
        </div>
        <div className="form-row">
          <label>Buyer</label>
          <input value={form.buyer ?? ''} onChange={(e) => set('buyer', e.target.value)} />
        </div>
      </div>

      <div className="form-row-inline">
        <div className="form-row">
          <label>OA Expected Date</label>
          <input type="date" value={form.oaExpectedDate ?? ''} onChange={(e) => set('oaExpectedDate', e.target.value)} />
        </div>
        <div className="form-row">
          <label>Next Follow-up</label>
          <input type="date" value={form.nextFollowUpDate ?? ''} onChange={(e) => set('nextFollowUpDate', e.target.value)} />
        </div>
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
      </div>

      <div className="form-row">
        <label>Notes</label>
        <textarea rows={2} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
      </div>

      <div className="modal-actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Create PO'}
        </button>
      </div>
    </form>
  )
}
