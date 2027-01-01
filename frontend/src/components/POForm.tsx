import { editableDates } from '../poDates'
import dayjs from 'dayjs'
import { useState } from 'react'
import type { CreatePOInput, POHeader, UpdatePOInput } from '../types/po'
import api, { checkLineSupport } from '../hooks/useAPI'

interface Props {
  initial?: POHeader
  onSaved: (po: POHeader) => void
  onCancel: () => void
}

const EMPTY: CreatePOInput = {
  ourPoNumber: '',
  poIssuedDate: '',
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
          poIssuedDate: initial.poIssuedDate,
          oaExpectedDate: initial.oaExpectedDate ?? '',
          vendorEsd: initial.vendorEsd ?? '',
          vendorEta: initial.vendorEta ?? '',
          nextFollowUpDate: initial.nextFollowUpDate ?? '',
          buyer: initial.buyer ?? '',
          notes: initial.notes ?? '',
        }
      : { ...EMPTY, poIssuedDate: dayjs().format('YYYY-MM-DD') }
  )
  const [oaReceived, setOaReceived] = useState(initial?.oaStatus === 'RECEIVED')
  const [lineCount, setLineCount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function set(field: keyof CreatePOInput, value: string) {
    setForm((f) => ({ ...f, [field]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!isEdit && !/^[A-Za-z0-9_-]+$/.test(form.ourPoNumber)) {
      setError('Use only letters, digits, hyphens and underscores for PO#.')
      return
    }
    setSaving(true)
    setError('')
    try {
      if (!isEdit && Number(lineCount) > 0) await checkLineSupport()
      // Strip empty optional strings to undefined
      const payload: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(form)) {
        if (v !== '' && v !== undefined) payload[k] = v
      }

      if (oaReceived !== (initial?.oaStatus === 'RECEIVED')) {
        payload.oaStatus = oaReceived ? 'RECEIVED' : 'PENDING'
        payload.oaReceiptDate = oaReceived ? dayjs().format('YYYY-MM-DD') : ''
      }
      if (isEdit) {
        payload.notes = form.notes ?? ''
        Object.assign(payload, editableDates(form))
      }
      else if (lineCount) payload.lineCount = Number(lineCount)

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

      {!isEdit && (
        <div className="form-row">
          <label htmlFor="line-count">Number of Lines (optional)</label>
          <input id="line-count" type="number" min={0} max={99} step={1} value={lineCount}
            placeholder="Leave blank to add lines later" onChange={e => setLineCount(e.target.value)} />
        </div>
      )}
      {error && <div className="alert alert-error">{error}</div>}

      <div className="form-row-inline">
        <div className="form-row">
          <label>PO# *</label>
          <input value={form.ourPoNumber} onChange={(e) => set('ourPoNumber', e.target.value)}
            disabled={isEdit} placeholder="2024-00123" />
        </div>
        <div className="form-row">
          <label>PO Date</label>
          <input type="date" value={form.poIssuedDate ?? ''} onChange={(e) => set('poIssuedDate', e.target.value)} />
        </div>
      </div>

      <label>
        <input type="checkbox" checked={oaReceived} onChange={e => setOaReceived(e.target.checked)} />
        OA Received
      </label>

      <div className="form-row-inline">
        <div className="form-row">
          <label>Buyer</label>
          <input value={form.buyer ?? ''} onChange={(e) => set('buyer', e.target.value)} />
        </div>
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
          <label>ESD</label>
          <input type="date" value={form.vendorEsd ?? ''} onChange={(e) => set('vendorEsd', e.target.value)} />
        </div>
        <div className="form-row">
          <label>ETA</label>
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
