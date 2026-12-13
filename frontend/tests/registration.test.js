import test from 'node:test'
import assert from 'node:assert/strict'
import { localPhone, newMatches, activeMatches } from '../src/lib/registration.js'

test('registration accepts local and prefixed numbers without losing digits', () => {
  const phone = '8000000000'
  for (const value of [
    phone,
    '+91 80000-00000',
    '0091 (80000) 00000',
    '91' + phone,
    '0' + phone,
  ]) {
    assert.equal(localPhone(value), phone)
  }
  assert.equal(localPhone('9100000000'), '9100000000')
})

test('malformed and overlong phone values stay invalid', () => {
  for (const value of [
    '+91 80000000',
    '+1 8000000000',
    '80000000001',
    '8000000000 ext. 12',
    '8000000000 / 8000000001',
  ]) {
    assert.doesNotMatch(localPhone(value), /^\d{10}$/)
  }
})

test('receipt recovery excludes existing visits and other people using a family phone', () => {
  const form = { patientName: 'Sample Visitor', patientPhone: '8000000000' }
  const row = { patient_name: 'SAMPLE visitor', patient_phone: form.patientPhone }
  const items = [
    { ...row, id: 'old' },
    { ...row, id: 'new' },
    { ...row, id: 'other', patient_name: 'Family member' },
  ]
  const attempt = { form, knownIds: new Set(['old']) }
  assert.deepEqual(newMatches(items, attempt), [items[1]])
  assert.deepEqual(newMatches(items, null), [])
})

test('a duplicate check matches only active visits with the same name and number', () => {
  const form = { patientName: '  Sample   visitor ', patientPhone: '8000000000' }
  const base = { patient_name: 'SAMPLE VISITOR', patient_phone: form.patientPhone }
  const rows = ['waiting', 'done', 'no_show', 'in_progress'].map((status) => ({
    ...base,
    status,
  }))
  rows.push(
    { ...base, status: 'waiting', patient_name: 'Family member' },
    { ...base, status: 'waiting', patient_phone: '8000000001' },
  )
  assert.deepEqual(activeMatches(rows, form), [rows[0], rows[3]])
  assert.deepEqual(activeMatches(rows, { ...form, patientName: '' }), [])
})
