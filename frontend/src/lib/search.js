// Matches how staff actually search at a desk: a token number, the start of a
// name, or the last few digits of the phone the patient just read out.
export function matchesSearch(token, query) {
  if (!query) {
    return true
  }

  const needle = query.trim().replace(/^#(?=\d)/, '').toLowerCase()

  if (!needle) {
    return true
  }

  if (token.patient_name.toLowerCase().includes(needle)) {
    return true
  }

  const isNumeric = /^\d+$/.test(needle)

  if (!isNumeric) {
    return false
  }

  // A typed number is either the token or the tail of a phone. Prefixing the
  // token match rather than substring-matching it keeps "12" off #112 but still matches
  // #120, which at this size would bury the row being looked for.
  return (
    String(token.token_number).startsWith(needle) ||
    (needle.length >= 3 && String(token.patient_phone || '').includes(needle))
  )
}
