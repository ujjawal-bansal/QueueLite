import { formatClock } from './datetime.js'

export function windowLabel(data) {
  const early = Date.parse(data?.earliest_ready_at)
  const late = Date.parse(data?.latest_ready_at)
  return Number.isFinite(early) && late > early && !data.estimate_after_closing
    ? formatClock(early) + ' – ' + formatClock(late)
    : ''
}

export function journeyCheck(data, travel) {
  if (!data) return 'unavailable'
  if (travel !== '' && (!/^\d{1,3}$/.test(travel) || Number(travel) > 240)) return 'invalid'
  if (data.estimate_after_closing) return 'closing'
  if (data.paused_until) return 'paused'
  if (!windowLabel(data) || !Number.isFinite(Date.parse(data.as_of))) return 'unavailable'
  if (travel === '') return 'unknown'
  if (Number(travel) === 0) return 'here'
  const center = Date.parse(data.estimated_ready_at) - Date.parse(data.as_of)
  if (center <= Number(travel) * 60000) return 'risk'
  const available = Date.parse(data.earliest_ready_at) - Date.parse(data.as_of)
  return available <= (Number(travel) + 10) * 60000 ? 'tight' : 'fits'
}

// Inputs stay on this device. Use the server's clock rather than the phone's.
// The lower end leaves room for the queue to move faster than the midpoint.
export function departure(data, travel, buffer) {
  if (
    !windowLabel(data) ||
    data.missed_window ||
    data.paused_until ||
    data.token?.status !== 'reserved'
  )
    return null
  if (
    !/^\d{1,3}$/.test(travel) ||
    Number(travel) > 240 ||
    !/^\d{1,2}$/.test(buffer) ||
    Number(buffer) > 60
  )
    return null
  const now = Date.parse(data.as_of)
  if (!Number.isFinite(now)) return null
  const at = Date.parse(data.earliest_ready_at) - (Number(travel) + Number(buffer)) * 60000
  return { due: at <= now, time: formatClock(at) }
}
