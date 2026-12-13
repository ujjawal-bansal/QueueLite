import test from 'node:test'
import assert from 'node:assert/strict'
import { sameCall, visitUnchanged } from '../src/lib/queueState.js'

const active = {
  id: 'one',
  status: 'in_progress',
  token_number: 1,
  called_in_at: '2026-12-13T04:00:00Z',
}
const next = { id: 'two', status: 'waiting', token_number: 2 }
const behind = { id: 'three', status: 'waiting', token_number: 3 }

test('call checks use the actual order including deferrals, not list order', () => {
  assert.equal(sameCall([behind, active, next], active, next), true)
  assert.equal(
    sameCall([active, { ...next, queue_position: 3.5 }, behind], active, next),
    false,
  )
  assert.equal(sameCall([next], undefined, next), true)
  assert.equal(sameCall([active, next], undefined, next), false)
  assert.equal(sameCall([], undefined, next), false)
})

test('a new call to the same token is a different consultation', () => {
  const calledAgain = { ...active, called_in_at: '2026-12-13T04:10:00Z' }
  assert.equal(sameCall([calledAgain, next], active, next), false)
  assert.equal(visitUnchanged([calledAgain], active), false)
  assert.equal(visitUnchanged([], active), false)
})

test('a follow-up change invalidates an undo but reminder delivery does not', () => {
  const done = { ...active, status: 'done' }
  assert.equal(visitUnchanged([{ ...done, follow_up_due_on: '2027-01-05' }], done), false)
  assert.equal(visitUnchanged([{ ...done, turn_notified_at: done.called_in_at }], done), true)
  assert.equal(visitUnchanged([{ ...done, follow_up_note: null }], done), true)
})
