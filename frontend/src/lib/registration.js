// Keep incomplete or malformed numbers editable. Never take a ten-digit
// slice of a longer number, since a tracking link goes to that exact phone.
export function localPhone(value) {
  const compact = value.replace(/[\s()-]/g, '')
  return compact.replace(/^(?:\+91|0091|91|0(?!0))(?=\d{10}$)/, '')
}

export function nameKey(value) {
  return (value || '').trim().replace(/\s+/g, ' ').toLowerCase()
}

export function activeMatches(tokens, form) {
  if (form.patientPhone.length !== 10 || !form.patientName.trim()) return []
  return tokens.filter(
    (token) =>
      (token.status === 'waiting' ||
        token.status === 'in_progress' ||
        token.status === 'reserved') &&
      samePatient(token, form),
  )
}

function samePatient(token, form) {
  return (
    token.patient_phone === form.patientPhone &&
    nameKey(token.patient_name) === nameKey(form.patientName)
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

// Web Crypto is available on older phones that lack randomUUID.
export function registrationId() {
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(
    bytes,
    (n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + n.toString(16).padStart(2, '0'),
  ).join('')
}
