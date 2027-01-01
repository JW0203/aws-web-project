import test from 'node:test'
import assert from 'node:assert/strict'
import { editableDates } from '../src/poDates.ts'

test('Cleared optional dates survive PATCH serialization without clearing the PO date', () => {
  const previous = { oaExpectedDate: '2026-01-01', vendorEsd: '2026-01-02',
    vendorEta: '2026-01-03', nextFollowUpDate: '2026-01-04' }
  for (const key of Object.keys(previous)) {
    const form = { ...previous, [key]: '', ourPoNumber: 'SYN-1', poIssuedDate: '2025-12-30' }
    const sent = JSON.parse(JSON.stringify(editableDates(form)))
    assert.deepEqual(sent, { ...previous, [key]: '' })
  }
})
