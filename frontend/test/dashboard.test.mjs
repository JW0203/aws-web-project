import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize, priority } from '../src/dashboard.ts'

const today = '2026-12-31'
const row = (tracking, extra = {}) => summarize({
  tracking, orderStatus: 'OPEN', poIssuedDate: '2026-12-25', oaStatus: 'PENDING', ...extra,
}, today)
const line = (vendorEta, aog = false, lineStatus = 'OPEN') => ({ vendorEta, aog, lineStatus })

test('OA is overdue only after three weekdays, excluding issue day', () => {
  assert.equal(row([]).age, 4)
  assert.equal(row([]).flags.oa, true)
  assert.equal(row([], { poIssuedDate: '2026-12-28' }).flags.oa, false)
  assert.equal(row([], { oaStatus: 'RECEIVED' }).flags.oa, false)
})

test('Only outstanding lines trigger alerts and cancelled lines do not count', () => {
  const r = row([line('2026-12-01', true, 'RECEIVED'), line('', true, 'CANCELLED'),
    line(today), line('2026-12-30'), line('2026-12-29')])
  assert.deepEqual([r.received, r.total, r.eta], [1, 4, '2026-12-29'])
  assert.deepEqual(r.flags, { aog: false, oa: true, late: true, today: true, open: true })
})

test('Completed and inactive orders never contribute to cards', () => {
  for (const r of [row([line(today, true, 'RECEIVED')]), row([line('', true, 'CANCELLED')]),
    row([], { orderStatus: 'CLOSED' }), row([], { orderStatus: 'CANCELLED' })]) {
    assert.equal(Object.values(r.flags).some(Boolean), false)
  }
})

test('Header ETA fallback and priority sorting', () => {
  const receivedOA = { oaStatus: 'RECEIVED' }
  const rows = [row([], receivedOA), row([], { ...receivedOA, vendorEta: today }),
    row([]), row([line('2026-12-27')]), row([line('', true)])]
  assert.deepEqual(rows.sort(priority).map(r => r.rank), [0, 1, 2, 3, 4])
})
