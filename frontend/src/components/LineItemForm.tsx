import { useState } from 'react'
import type { POLineItem } from '../types/po'
import api, { checkLineSupport } from '../hooks/useAPI'

interface Props {
  poId: string
  line?: POLineItem
  next: number
  onSaved: () => void
  onCancel: () => void
}

export default function LineItemForm({ poId, line, next, onSaved, onCancel }: Props) {
  const [notes, setNotes] = useState(line?.notes ?? '')
  const [status, setStatus] = useState<string>(line?.lineStatus ?? 'OPEN')
  const [aog, setAog] = useState(line?.aog ?? false)
  const [dates, setDates] = useState({
    vendorEsd: line?.vendorEsd ?? '',
    vendorEta: line?.vendorEta ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await checkLineSupport()
      const path = '/pos/' + encodeURIComponent(poId) + '/lines'
      const body = { ...dates, notes, aog, lineStatus: status }
      if (line) await api.patch(path + '/' + line.lineId, { ...body, version: line.version })
      else await api.post(path, body)
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save}>
      <div className="modal-title">{line ? 'Edit' : 'Add'} Line #{line?.lineId ?? String(next).padStart(2, '0')}</div>
      {error && <div role="alert" className="alert alert-error">{error}</div>}
      <div className="form-row">
        <label htmlFor="line-notes">Notes</label>
        <textarea id="line-notes" autoFocus rows={4} maxLength={2000} value={notes}
          placeholder="Add a follow-up note. Avoid confidential details."
          onChange={e => setNotes(e.target.value)} />
      </div>
      <div className="form-row">
        <label htmlFor="line-status">Status</label>
        <select id="line-status" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="OPEN">Open</option>
          <option value="PARTIALLY_SHIPPED">Partially shipped</option>
          <option value="SHIPPED">Shipped</option>
          <option value="PARTIALLY_RECEIVED">Partially received</option>
          <option value="RECEIVED">Received</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>
      <label className="check-field"><input type="checkbox" checked={aog}
        onChange={e => setAog(e.target.checked)} /> AOG (Aircraft on Ground)</label>
      <div className="form-row-inline">
        {(['vendorEsd', 'vendorEta'] as const).map((key, i) => (
          <div key={key} className="form-row">
            <label htmlFor={key}>{['ESD', 'ETA'][i]}</label>
            <input id={key} type="date" value={dates[key]}
              onChange={e => setDates({ ...dates, [key]: e.target.value })} />
          </div>
        ))}
      </div>
      <div className="modal-actions">
        <button type="button" disabled={saving} onClick={onCancel}>Cancel</button>
        <button className="primary" disabled={saving}>{saving ? 'Saving…' : line ? 'Save Changes' : 'Add Line'}</button>
      </div>
    </form>
  )
}
