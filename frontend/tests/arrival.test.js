import test from 'node:test'
import assert from 'node:assert/strict'
import { departure, windowLabel } from '../src/lib/arrival.js'
import { arrivalMetrics, waitedMinutes } from '../src/lib/report.js'
const ticket = {
  token: { status: 'reserved' },
  as_of: '2026-08-28T05:00:00Z',
  earliest_ready_at: '2026-08-28T05:45:00Z',
  latest_ready_at: '2026-08-28T06:00:00Z',
}
test('travel and buffer subtract from the earliest end in clinic time', () => {
  assert.equal(windowLabel(ticket), '11:15 am – 11:30 am')
  assert.deepEqual(departure(ticket, '20', '10'), { due: false, time: '10:45 am' })
  assert.equal(departure(ticket, '35', '10').due, true)
})
test('pause, closing, missing estimates, bad input and check-in suppress departure', () => {
  for (const changes of [
    { paused_until: ticket.earliest_ready_at },
    { estimate_after_closing: true },
    { latest_ready_at: null },
    { token: { status: 'waiting' } },
  ])
    assert.equal(departure({ ...ticket, ...changes }, '15', '10'), null)
  for (const duration of ['', '-1', '30.2', '241'])
    assert.equal(departure(ticket, duration, '10'), null)
})
test('separate remote and on-site minutes, exclude unobserved arrivals and cancellations', () => {
  const item = {
    status: 'done',
    remote: true,
    created_at: ticket.as_of,
    checked_in_at: ticket.earliest_ready_at,
    called_in_at: ticket.latest_ready_at,
  }
  assert.equal(waitedMinutes(item), 15)
  const summary = arrivalMetrics([
    item,
    { remote: true, status: 'reserved' },
    { remote: true, status: 'cancelled' },
    { ...item, checked_in_at: null },
  ])
  assert.deepEqual(summary, {
    remote: 4,
    pending: 1,
    cancelled: 1,
    arrived: 1,
    virtual: 45,
    measured: 1,
    median: 15,
    p90: 15,
  })
})
