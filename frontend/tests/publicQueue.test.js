import test from 'node:test'
import assert from 'node:assert/strict'
import { validTicket, validBoard, tokenNumber } from '../src/lib/publicQueue.js'
import { boardMessages } from '../src/lib/board.js'

const clinic = { slug: 'demo', name: 'Sample Clinic' }
const token = { id: 'abc-45', token_number: 45, status: 'waiting' }
const ticket = { clinic, current_token_number: null, patients_ahead: 0, token }
const board = {
  clinic,
  current_token_number: 42,
  waiting_count: 3,
  seen_count: 40,
  recently_called: [42, 41],
}

test('printed prefixes, leading zeroes and local digits refer to one token', () => {
  for (const input of ['# ०४५', ' 45 ', '४५', '00045', '#45'])
    assert.equal(tokenNumber(input), '45')
  assert.equal(tokenNumber('2147483647'), '2147483647')
})

test('a range, decimal, sign or stray character cannot silently become another token', () => {
  for (const input of [
    '',
    '0',
    '000',
    '#',
    '4-5',
    '4 5',
    '+45',
    '-45',
    '४.५',
    '45a',
    '४#५',
    '1e2',
    '2147483648',
    '9'.repeat(500),
  ])
    assert.equal(tokenNumber(input), null, input)
})

test('private tickets match both the visit and clinic before displaying a name', () => {
  assert.ok(validTicket(ticket, 'ABC-45', 'demo'))
  assert.equal(validTicket(ticket, 'abc-46', 'demo'), false)
  assert.equal(validTicket(ticket, token.id, 'another'), false)
  for (const overrides of [{ status: 'unknown' }, { token_number: -1 }, { patient_name: {} }]) {
    assert.equal(
      validTicket({ ...ticket, token: { ...token, ...overrides } }, token.id, 'demo'),
      false,
    )
  }
  assert.equal(validTicket({ ...ticket, patients_ahead: null }, token.id, 'demo'), false)
})

test('the board accepts idle queues and rejects invalid calls, counts and clinic details', () => {
  assert.ok(
    validBoard({ ...board, current_token_number: null, recently_called: [] }, '', 'demo'),
  )
  for (const overrides of [
    { current_token_number: 0 },
    { waiting_count: -1 },
    { seen_count: '4' },
    { recently_called: [null] },
    { clinic: { slug: 'unknown' } },
    { clinic: { ...clinic, doctor_name: {} } },
  ])
    assert.equal(validBoard({ ...board, ...overrides }, '', 'demo'), false)
})

test('a lookup must explicitly identify the requested number even if missing', () => {
  const found = { token_number: 45, found: true, status: 'waiting', patients_ahead: 0 }
  const missing = { token_number: 45, found: false }
  for (const lookup of [found, missing]) {
    assert.ok(validBoard({ ...board, lookup }, '45', 'demo'))
    assert.equal(validBoard({ ...board, lookup }, '46', 'demo'), false)
  }
  assert.equal(validBoard(board, '45', 'demo'), false)
  assert.equal(
    validBoard({ ...board, lookup: { ...found, patients_ahead: -1 } }, '45', 'demo'),
    false,
  )
})

test('board controls and visit states have both Hindi and English copy', () => {
  assert.deepEqual(Object.keys(boardMessages.hi).sort(), Object.keys(boardMessages.en).sort())
  for (const t of Object.values(boardMessages)) {
    for (const key of ['waiting', 'in_progress', 'no_show', 'done']) assert.ok(t[key])
    assert.match(t.unknown(45), /#45/)
  }
})
