const knownStatus = new Set([
  'waiting',
  'in_progress',
  'no_show',
  'done',
  'reserved',
  'cancelled',
])
const isNumber = (value) => Number.isSafeInteger(value) && value > 0
const isCount = (value) => Number.isSafeInteger(value) && value >= 0
const isCurrent = (value) => value === null || isNumber(value)

function validClinic(clinic, slug) {
  return (
    typeof slug === 'string' &&
    clinic?.slug === slug &&
    ['name', 'doctor_name', 'address', 'phone', 'maps_url'].every(
      (key) => clinic[key] == null || typeof clinic[key] === 'string',
    )
  )
}

function validVisit(token, stats) {
  return (
    isNumber(token?.token_number) &&
    knownStatus.has(token.status) &&
    (!['waiting', 'reserved'].includes(token.status) || isCount(stats.patients_ahead))
  )
}

// Never show an unexpected identity or treat unknown status as waiting.
export function validTicket(data, id, slug) {
  const token = data?.token
  return (
    validClinic(data?.clinic, slug) &&
    typeof token?.id === 'string' &&
    token.id.toLowerCase() === id.toLowerCase() &&
    validVisit(token, data) &&
    isCurrent(data.current_token_number) &&
    (token.patient_name == null || typeof token.patient_name === 'string')
  )
}

export function validBoard(data, number, slug) {
  if (
    !validClinic(data?.clinic, slug) ||
    !isCurrent(data?.current_token_number) ||
    !isCount(data.waiting_count) ||
    !isCount(data.seen_count) ||
    !Array.isArray(data.recently_called) ||
    !data.recently_called.every(isNumber)
  )
    return false
  if (!number) return true
  const item = data.lookup
  return (
    item?.token_number === Number(number) &&
    (item.found === false || (item.found === true && validVisit(item, item)))
  )
}

// An optional printed # and Devanagari digits represent the same number.
// Reject mixed text and multiple numbers instead of silently joining them.
export function tokenNumber(input) {
  const digits = input
    .trim()
    .replace(/^#\s*/, '')
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966))
  if (!/^\d+$/.test(digits)) return null
  const value = Number(digits)
  return isNumber(value) && value <= 2147483647 ? String(value) : null
}
