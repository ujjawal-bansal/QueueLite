import test from 'node:test'
import assert from 'node:assert/strict'
import { departure, windowLabel, journeyCheck } from '../src/lib/arrival.js'
import { arrivalMetrics, waitedMinutes } from '../src/lib/report.js'
const ticket = {
  token: { status: 'reserved' },
  as_of: '2026-08-28T05:00:00Z',
  earliest_ready_at: '2026-08-28T05:45:00Z',
  estimated_ready_at: '2026-08-28T05:52:00Z',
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
    observed: 0,
    passed: 0,
    virtual: 45,
    measured: 1,
    median: 15,
    p90: 15,
  })
})
test('preview uses the early bound including ten minutes and errs on the side of caution', () => {
  assert.equal(journeyCheck(ticket, ''), 'unknown')
  assert.equal(journeyCheck(ticket, '34'), 'fits')
  assert.equal(journeyCheck(ticket, '35'), 'tight')
  assert.equal(journeyCheck(ticket, '51'), 'tight')
  assert.equal(journeyCheck(ticket, '52'), 'risk')
  assert.equal(journeyCheck(ticket, '240'), 'risk')
  assert.equal(journeyCheck(ticket, '0'), 'here')
  for (const text of [' ', '-1', '1.2', '241', '1000'])
    assert.equal(journeyCheck(ticket, text), 'invalid')
  assert.equal(journeyCheck({ ...ticket, paused_until: ticket.latest_ready_at }, ''), 'paused')
  assert.equal(journeyCheck({ ...ticket, estimate_after_closing: true }, '0'), 'closing')
  assert.equal(journeyCheck({ ...ticket, as_of: null }, '10'), 'unavailable')
})
test('the passed count includes eligible remote arrivals only and is independent of later calls', () => {
  const visit = { remote: true, checked_in_at: ticket.as_of, passed_at_check_in: true }
  const metrics = arrivalMetrics([
    visit,
    { ...visit, passed_at_check_in: false },
    { ...visit, passed_at_check_in: null },
    { ...visit, checked_in_at: null },
    { ...visit, remote: false },
  ])
  assert.equal(metrics.observed, 2)
  assert.equal(metrics.passed, 1)
})
