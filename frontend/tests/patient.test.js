import test from 'node:test'
import assert from 'node:assert/strict'
import { earlierVisit, patientView, messages } from '../src/lib/patient.js'
import { matchesSearch } from '../src/lib/search.js'

for (const language of ['hi', 'en']) {
  const t = messages[language]
  const view = (status, ahead, late = false, time = '3 pm') =>
    patientView(
      { token: { status }, patients_ahead: ahead, estimate_after_closing: late },
      language,
      time,
    )
  test(language + ' prioritizes visit state over estimates', () => {
    for (const status of ['in_progress', 'done', 'no_show']) {
      const result = view(status, 0, true)
      assert.equal(result.title, t[status])
      assert.equal(result.time, undefined)
    }
    assert.equal(view('waiting', 0).title, t.next)
    assert.equal(view('waiting', 0, true).note, t.late)
    assert.equal(view('waiting', 0, true).time, t.ask)
    assert.equal(view('waiting', 1, true).time, t.ask)
    assert.equal(view('waiting', 3).note, t.near)
    assert.equal(view('waiting', 4).note, t.far)
    assert.equal(view('waiting', 3, false, '').note, t.noTime)
  })
}
test('patient messages have the same keys', () => {
  assert.deepEqual(Object.keys(messages.en).sort(), Object.keys(messages.hi).sort())
})
test('search matches a printed token, name or phone fragment', () => {
  const row = {
    patient_name: 'Example Visitor',
    patient_phone: '0000000789',
    token_number: 120,
  }
  for (const query of ['#120', '12', '789', ' VISITOR ', ''])
    assert.ok(matchesSearch(row, query))
  for (const query of ['20', '89', 'nothing']) assert.ok(!matchesSearch(row, query))
})

test('IST midnight separates old links even when both times are on the same UTC date', () => {
  const issued = '2026-12-12T18:29:59Z'
  const next = 'Sat, 12 Dec 2026 18:30:00 GMT'
  assert.equal(earlierVisit(issued, next), true)
  assert.equal(earlierVisit(issued, Date.parse(next)), true)
  assert.equal(earlierVisit(issued, issued), false)
  assert.equal(earlierVisit(issued, null, Date.parse(next)), true)
  assert.equal(earlierVisit('invalid', next), false)
  assert.equal(earlierVisit(undefined, next), false)
  assert.equal(earlierVisit(issued, issued, Date.parse(next)), false)
})
