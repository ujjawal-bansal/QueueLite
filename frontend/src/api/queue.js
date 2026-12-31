// Unset means misconfigured; an explicit empty value means "same origin",
// which is how the dev server (and any single-origin deploy) talks to the API.
const RAW_API_BASE_URL = import.meta.env.VITE_API_BASE_URL
const API_BASE_URL =
  RAW_API_BASE_URL === undefined ? null : RAW_API_BASE_URL.replace(/\/+$/, '')

export class ApiError extends Error {
  constructor(message, status, namedAccess = false) {
    super(message)
    this.namedAccess = namedAccess
    this.name = 'ApiError'
    this.status = status
  }
}

// A sleeping free-tier server drops the first request while it wakes, which at
// a clinic desk looks like the app is broken. Retry the safe-to-repeat calls
// instead of surfacing that. Even setting the same status twice could
// overwrite another desk's work in between, so only reads are retried.
// A free-tier instance takes 30-60s to come back from a redeploy or a sleep,
// so a 10s window gave up while the server was still on its way. Cover a
// realistic restart instead of making staff re-tap and wonder what broke.
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 12000, 15000, 15000]

// Cancel the backoff too. A previous lookup must not wake up later and
// start polling for the wrong number after a tab or connection change.
function wait(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(finish, ms)
    function finish() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    signal?.addEventListener('abort', finish, { once: true })
  })
}

// Lets the UI say "reconnecting" instead of appearing frozen while a sleeping
// server wakes up.
const retryListeners = new Set()

export function onRetry(listener) {
  retryListeners.add(listener)
  return () => retryListeners.delete(listener)
}

const announceRetry = (state) => {
  retryListeners.forEach((listener) => listener(state))
}

// Keep the visible identity in memory only. A second tab can change the HTTP-only cookie.
let visibleStaff = ''
export function bindStaff(id) {
  visibleStaff = id
}

async function request(path, options = {}) {
  if (API_BASE_URL === null) {
    throw new ApiError('VITE_API_BASE_URL is not set', 0)
  }

  const staffAtStart = visibleStaff
  const method = (options.method || 'GET').toUpperCase()
  const {
    allowRetry = true,
    onDate,
    onAttempt,
    notifyRetry = announceRetry,
    ...fetchOptions
  } = options
  const canRetry = allowRetry && method === 'GET'
  const attempts = canRetry ? RETRY_DELAYS_MS.length + 1 : 1

  let response
  let lastError

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (options.signal?.aborted) throw new ApiError('Request cancelled', 0)
    onAttempt?.()
    try {
      response = await fetch(`${API_BASE_URL}${path}`, {
        // The staff session is an httpOnly cookie, so it has to ride along.
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(staffAtStart ? { 'X-Staff-ID': staffAtStart } : {}),
          ...options.headers,
        },
        ...fetchOptions,
      })
      lastError = null
    } catch {
      if (options.signal?.aborted) throw new ApiError('Request cancelled', 0)
      lastError = new ApiError('Cannot reach the server. Check your connection.', 0)
    }

    // 502/503/504 are what a platform returns while the instance is starting.
    const isWaking = response && [502, 503, 504].includes(response.status)

    if (!lastError && !isWaking) {
      break
    }

    if (attempt < attempts - 1) {
      notifyRetry({ retrying: true, attempt: attempt + 1, total: attempts - 1 })
      await wait(RETRY_DELAYS_MS[attempt], options.signal)
      continue
    }

    // Fall through on the last failure so the UI leaves retry mode.
  }

  if (canRetry) notifyRetry({ retrying: false, attempt: 0, total: 0 })

  if (lastError) {
    throw lastError
  }

  if (response.status === 401 && staffAtStart && visibleStaff === staffAtStart)
    window.dispatchEvent(new Event('desk-locked'))
  let result

  try {
    result = await response.json()
  } catch {
    throw new ApiError('Could not read server response', response.status, !!staffAtStart)
  }

  if (!response.ok || !result || result.success === false) {
    const error = new ApiError(
      result?.error || 'Request failed',
      response.status,
      !!staffAtStart || result?.named_access === true,
    )
    // A proxy error page must never trigger a pending passcode submission.
    error.signedOut = path === '/api/auth/session' && response.status === 401 && result?.success === false
    throw error
  }

  // A previous-day token can still resolve. Prefer the response clock to
  // the patient's phone clock without adding a request or changing the DTO.
  onDate?.(response.headers.get('Date'))
  return result.data
}

export function login(passcode) {
  return request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  })
}

// Break-glass sign-in. 404 means no recovery code is configured for this
// deployment, which the login screen shows as instructions instead of a form.
export function recoverAccess(code) {
  return request('/api/auth/recover', {
    method: 'POST',
    body: JSON.stringify({ code }),
  })
}

export function getAuthMethods() {
  return request('/api/auth/methods', { allowRetry: false })
}

export function signInWithGoogle(credential) {
  return request('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential }),
  })
}

export function logout() {
  return request('/api/auth/logout', { method: 'POST' })
}

export function getSession(options) {
  return request('/api/auth/session', { ...options, cache: 'no-store' })
}

// The first session read can wake the server. Bound both a silent connection
// and the overall wait, without changing the desk's periodic identity checks.
export async function readInitialSession(signal) {
  const deadline = Date.now() + 70000
  for (let attempt = 0; !signal.aborted && Date.now() < deadline; attempt++) {
    const controller = new AbortController()
    const abort = () => controller.abort()
    const timeout = setTimeout(abort, Math.min(8000, deadline - Date.now()))
    signal.addEventListener('abort', abort, { once: true })
    try {
      const data = await getSession({ signal: controller.signal, allowRetry: false })
      if (data?.signed_in !== true || !['passcode', 'google', 'recovery', 'named'].includes(data.via)) {
        throw new ApiError('Invalid session response', 200)
      }
      return data
    } catch (error) {
      const retryable = controller.signal.aborted || [0, 502, 503, 504].includes(error.status)
      if (signal.aborted || !navigator.onLine || !retryable) throw error
    } finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
    }
    const pause = Math.min(1000 * 2 ** attempt, 5000, deadline - Date.now())
    if (pause > 0) await wait(pause, signal)
  }
  throw new ApiError('Session check timed out', 0)
}

export function namedLogin(username, passcode, code) {
  return request(code === undefined ? '/api/auth/login' : '/api/auth/activate', {
    method: 'POST',
    body: JSON.stringify({ username, passcode, code }),
  })
}

export function markActive() {
  return request('/api/auth/active', { method: 'POST' })
}

export function getTeam(slug) {
  return readRecords('/api/clinics/' + slug + '/staff', true)
}

export function manageStaff(slug, username, action, revision) {
  return request('/api/clinics/' + slug + '/staff', {
    method: 'POST',
    body: JSON.stringify({ username, action, revision }),
  })
}

export async function getStaffReport(slug, download = false) {
  const path = '/api/clinics/' + slug + '/report'
  const result = download
    ? await request(path + '/export', { method: 'POST' })
    : await readRecords(path, true)
  if (!Array.isArray(result?.tokens)) throw new ApiError('Could not load the report.', 0)
  return result
}

export function getClinic(signal) {
  return request('/api/clinic', { signal })
}

// An explicit staff action can depend on records another desk just changed.
// Keep the check short. A late retry must never trigger a delayed write.
async function readRecords(path, verify) {
  if (!verify) return request(path)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    return await request(path, {
      allowRetry: false,
      cache: 'no-store',
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

export async function getQueueToday(slug, { verify = false } = {}) {
  const queue = await readRecords(`/api/clinics/${slug}/queue/today`, verify)
  if (!Array.isArray(queue?.tokens)) {
    throw new ApiError('Could not read the queue.', 0)
  }
  return queue
}

// A successful HTTP status alone is insufficient for a queue update.
// A partial response must leave the last usable list and form intact.
async function writeToken(path, options) {
  const token = await request(path, options)
  if (!token?.id || !Number.isInteger(token.token_number) || !token.status) {
    throw new ApiError('Could not confirm the token.', 0)
  }
  return token
}

export function addPatient(slug, patientName, patientPhone, options) {
  return writeToken(`/api/clinics/${slug}/tokens`, {
    method: 'POST',
    body: JSON.stringify({
      patient_name: patientName,
      patient_phone: patientPhone,
      ...options,
    }),
  })
}

// Calls in whoever is at the front. The desk has no per-patient call button:
// patients are seen in queue order, so there is one control, not one per row.
// Not retried: it is a POST, and a repeat would call in two patients.
export function callNext(slug, next, active) {
  return writeToken(`/api/clinics/${slug}/call-next`, {
    method: 'POST',
    body: JSON.stringify({
      expected_next: next.id,
      expected_current: active?.id ?? null,
      revision: next.revision,
      current_revision: active?.revision,
    }),
  })
}

export function changeToken(slug, token, action, places) {
  return writeToken(`/api/clinics/${slug}/tokens/${token.id}/${action}`, {
    method: 'PATCH',
    body: JSON.stringify({ revision: token.revision, places }),
  })
}

export function invitePatient(slug) {
  return request(`/api/clinics/${slug}/invitations`, { method: 'POST' })
}

export function updatePolicy(slug, action, version) {
  return request(`/api/clinics/${slug}/availability`, {
    method: 'POST',
    body: JSON.stringify({ action, policy_version: version }),
  })
}

export async function previewRegistration(slug, invite, signal) {
  const details = await request(`/api/clinics/${slug}/join/preview`, {
    method: 'POST',
    signal,
    body: JSON.stringify({ invite }),
  })
  if (
    !details?.clinic ||
    details.clinic.slug !== slug ||
    !(Date.parse(details.expires_at) > Date.parse(details.as_of)) ||
    !(Date.parse(details.earliest_ready_at) >= Date.parse(details.as_of)) ||
    !(Date.parse(details.estimated_ready_at) >= Date.parse(details.earliest_ready_at)) ||
    !(Date.parse(details.latest_ready_at) > Date.parse(details.estimated_ready_at)) ||
    typeof details.estimate_after_closing !== 'boolean'
  )
    throw new Error('Could not verify this registration window.')
  return details
}

export function registerRemotely(slug, details) {
  return request(`/api/clinics/${slug}/join`, { method: 'POST', body: JSON.stringify(details) })
}

export function muteMessages(slug, id) {
  return request(`/api/clinics/${slug}/tokens/${id}/mute`, { method: 'POST' })
}

// Public waiting-room board. `tokenNumber` optionally asks "where is number 47",
// which is what a patient given only a number over the phone can look up.
export function getBoard(slug, tokenNumber, options) {
  const query = tokenNumber ? `?token=${encodeURIComponent(tokenNumber)}` : ''

  return request(`/api/clinics/${slug}/board${query}`, options)
}

export async function getFollowUps(slug, { verify = false } = {}) {
  const data = await readRecords(`/api/clinics/${slug}/follow-ups`, verify)
  if (!Array.isArray(data?.follow_ups)) throw new ApiError('Could not read follow-ups.', 0)
  return data
}

export function addFollowUp(slug, tokenId, days, note) {
  return request(`/api/clinics/${slug}/tokens/${tokenId}/follow-up`, {
    method: 'POST',
    body: JSON.stringify({ days, note }),
  })
}

export function completeFollowUp(slug, followUpId) {
  return request(`/api/clinics/${slug}/follow-ups/${followUpId}/done`, {
    method: 'PATCH',
  })
}

export function cancelFollowUp(slug, followUpId) {
  return request(`/api/clinics/${slug}/follow-ups/${followUpId}/cancel`, {
    method: 'PATCH',
  })
}

export function getTokenStatus(slug, tokenId, options) {
  return request(`/api/clinics/${slug}/tokens/${tokenId}`, options)
}
