import test from 'node:test'
import assert from 'node:assert/strict'
import { etaState } from '../src/eta.ts'

const state = (vendorEta, lineStatus = 'OPEN', fallback) =>
  etaState({ lineId: '01', vendorEta, lineStatus }, fallback, '2026-12-31')

test('ETA uses calendar days and line dates override PO dates', () => {
  assert.equal(state('2026-12-29', 'OPEN', '2027-01-02').label, '2 days overdue')
  assert.equal(state('', 'SHIPPED', '2026-12-30').label, '1 day overdue')
  assert.equal(state('2026-12-31').kind, 'today')
  assert.equal(state('2027-01-01').kind, 'future')
  assert.equal(state('').kind, 'missing')
})

test('Partial receipt remains pending until completed', () => {
  assert.equal(state('2026-12-30', 'PARTIALLY_RECEIVED').kind, 'late')
  for (const status of ['RECEIVED', 'CANCELLED', 'CLOSED']) {
    assert.equal(state('2026-12-30', status), null)
  }
})
