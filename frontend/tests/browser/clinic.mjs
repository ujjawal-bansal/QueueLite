// Isolated, per-test clinic. No requests to a real API or messaging service.
export async function mockClinic(page, options = {}) {
  const clinic = {
    name: 'Dev Eye Care',
    slug: 'demo',
    doctor_name: 'Dr. A. Kumar',
    address: 'Civil Lines, Moradabad, Uttar Pradesh',
    maps_url: 'https://example.invalid/',
    phone: '+910000000000',
    opens_at: '10:00:00',
    closes_at: '18:00:00',
  }
  const names = [
    'Kiran Shah',
    'Aditi Sharma',
    'Mohit Gupta',
    'Anjali Verma',
    'Aarav Singh',
    'Neha Kapoor',
    'Rahul Joshi',
    'Riya Patel',
    'Abhay Jain',
    'Priya Agarwal',
    'Ishaan Rao',
    'Kavita Das',
    'Manish Kumar',
  ]
  const at = (minute) => new Date(Date.UTC(2026, 11, 13, 4, 30 + minute)).toISOString()
  const token = (n, status) => ({
    id: 'test-' + n,
    token_number: n,
    status,
    patient_name: names[(n - 2 + names.length) % names.length],
    patient_phone: '000000' + String(n).padStart(4, '0'),
    created_at: at(n * 3),
    called_in_at: ['done', 'in_progress'].includes(status) ? at(n * 4) : null,
    completed_at: status === 'done' ? at(n * 4 + 4) : null,
    queue_position: null,
  })
  const tokens =
    options.tokens ??
    Array.from({ length: options.count ?? 60 }, (_, i) =>
      token(
        i + 1,
        i === 41
          ? 'in_progress'
          : i > 41
            ? 'waiting'
            : [12, 34].includes(i)
              ? 'no_show'
              : 'done',
      ),
    )
  if (!options.tokens && tokens[45]) tokens[45].queue_position = 48.5
  const visits =
    options.visits ??
    [-2, 0, 2, 10].map((days_until, i) => ({
      ...token(i + 1, 'done'),
      days_until,
      due_on: at(days_until * 1440).slice(0, 10),
      note: i % 2 ? '' : 'Bring previous reports',
    }))
  const state = { signedIn: true, tokens, visits, calls: [], ...options }
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.hostname !== '127.0.0.1') return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.replace(/^\/api\/(clinics\/demo\/)?/, '')
    const method = request.method()
    state.calls.push(method + ' ' + path)
    const ok = (data) =>
      route.fulfill({
        headers: { Date: new Date(state.now || at(180)).toUTCString() },
        json: { success: true, data },
      })
    const fail = (status = 400) =>
      route.fulfill({ status, json: { success: false, error: 'Request unavailable' } })
    if (state.delay) await new Promise((resolve) => setTimeout(resolve, state.delay))
    if (state.fail === path) return fail(500)
    if (state.sleep === path) {
      state.sleep = null
      return fail(503)
    }
    if (path === 'auth/methods') return ok({ google_client_id: null })
    if (path === 'auth/session') return state.signedIn ? ok({ signed_in: true, clinic_slug: 'demo', via: 'passcode' }) : fail(401)
    if (path === 'auth/recover') return fail(404)
    if (path === 'auth/login' || path === 'auth/logout') {
      state.signedIn = path === 'auth/login'
      return ok({})
    }
    if (path === 'clinic') return ok(clinic)
    const waiting = tokens
      .filter((t) => t.status === 'waiting')
      .sort(
        (a, b) => (a.queue_position ?? a.token_number) - (b.queue_position ?? b.token_number),
      )
    const current = tokens.find((t) => t.status === 'in_progress')
    const stats = {
      queue_read_only: state.readOnly,
      clinic,
      current_token_number: current?.token_number ?? null,
      waiting_count: waiting.length,
      minutes_per_patient: 4,
      pace_measured: true,
    }
    const estimate = {
      patients_ahead: state.ahead ?? 2,
      estimated_ready_at: at(180),
      estimate_after_closing: !!state.late,
    }
    if (path === 'board') {
      const num = Number(url.searchParams.get('token'))
      const item = tokens[num - 1]
      return ok({
        ...stats,
        seen_count: tokens.filter((t) => t.status === 'done').length,
        recently_called: tokens
          .filter((t) => t.called_in_at)
          .reverse()
          .slice(0, 5)
          .map((t) => t.token_number),
        lookup: num
          ? { token_number: num, found: !!item, status: item?.status, ...estimate }
          : undefined,
      })
    }
    if (method === 'GET' && path.startsWith('tokens/')) {
      const item = tokens.find((t) => path === 'tokens/' + t.id)
      if (!item) return fail(404)
      const { id, token_number, patient_name, created_at, called_in_at } = item
      return ok({
        ...stats,
        ...estimate,
        token: {
          id,
          token_number,
          patient_name,
          created_at,
          called_in_at,
          status: state.status || item.status,
        },
      })
    }
    if (!state.signedIn) return fail(401)
    if (path === 'queue/today')
      return ok({
        ...stats,
        tokens,
        pace_source: 'today',
        auto_reminders: true,
        reminder_lead_patients: 3,
      })
    if (path === 'follow-ups') return ok({ follow_ups: visits, queue_read_only: state.readOnly })
    if (path === 'call-next' && method === 'POST' && waiting[0]) {
      if (current) current.status = 'done'
      return ok(Object.assign(waiting[0], { status: 'in_progress' }))
    }
    if (path === 'tokens' && method === 'POST') {
      const { patient_name, patient_phone } = request.postDataJSON()
      if (!patient_name || !/^\d{10}$/.test(patient_phone)) return fail()
      const item = { ...token(tokens.length + 1, 'waiting'), ...request.postDataJSON() }
      tokens.push(item)
      return ok({ ...item, ...estimate, patients_ahead: waiting.length, notified: false })
    }
    const [resource, id, action] = path.split('/')
    if (resource === 'follow-ups' && method === 'PATCH') {
      const index = visits.findIndex((v) => v.id === id)
      if (index === -1) return fail(404)
      return ok(visits.splice(index, 1)[0])
    }
    const item = tokens.find((t) => t.id === id)
    if (item && action === 'follow-up' && method === 'POST') {
      const { days, note } = request.postDataJSON()
      const due_on = at(days * 1440).slice(0, 10)
      Object.assign(item, {
        follow_up_status: 'scheduled',
        follow_up_due_on: due_on,
        follow_up_note: note,
      })
      const followUp = { ...item, due_on, note, status: 'scheduled' }
      if (days <= 30) visits.push({ ...followUp, days_until: days })
      return ok(followUp)
    }
    if (item && method === 'PATCH') {
      if (action === 'push-back') {
        const position = (t) => t.queue_position ?? t.token_number
        const index = Math.min(request.postDataJSON().places, waiting.length) - 1
        if (index >= 0) {
          const anchor = position(waiting[index])
          item.queue_position = waiting[index + 1]
            ? (anchor + position(waiting[index + 1])) / 2
            : anchor + 1
        }
      }
      item.status = {
        'no-show': 'no_show',
        done: 'done',
        restore: 'waiting',
        'push-back': 'waiting',
      }[action]
      return ok(item)
    }
    return fail(404)
  })
  return state
}
