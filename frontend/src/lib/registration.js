// Keep incomplete or malformed numbers editable. Never take a ten-digit
// slice of a longer number, since a tracking link goes to that exact phone.
export function localPhone(value) {
  const compact = value.replace(/[\s()-]/g, '')
  return compact.replace(/^(?:\+91|0091|91|0(?!0))(?=\d{10}$)/, '')
}

export function samePatient(token, form) {
  return (
    token.patient_phone === form.patientPhone &&
    token.patient_name.trim().toLowerCase() === form.patientName.trim().toLowerCase()
  )
}

// A disconnected POST may have succeeded. Existing tokens for a family
// sharing one phone must never be inferred to be the missing receipt.
export function newMatches(tokens, attempt) {
  if (!attempt) return []
  return tokens.filter(
    (token) => !attempt.knownIds.has(token.id) && samePatient(token, attempt.form),
  )
}
