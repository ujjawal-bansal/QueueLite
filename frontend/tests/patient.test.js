import test from 'node:test'
import assert from 'node:assert/strict'
import { patientView, messages } from '../src/lib/patient.js'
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
