import { test, expect } from '@playwright/test'
import { mockClinic } from './clinic.mjs'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const desk = '/staff/demo'
const patient = '/q/demo/test-45'

test('sign in, navigation, sign out, recovery fallback', async ({ page }) => {
  const state = await mockClinic(page, { signedIn: false })
  await page.goto('/')
  await page.getByText('Staff sign in').click()
  await expect(page.getByLabel('Passcode')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toBeVisible()
  await button(page, 'Forgot the passcode?').click()
  await page.locator('input').fill('example')
  await page.keyboard.press('Enter')
  await expect(page.getByText('No recovery code is set up')).toBeVisible()
  await button(page, 'Back to passcode').click()
  await page.getByLabel('Passcode').fill('example')
  await page.keyboard.press('Enter')
  await expect(page.locator('.serving-panel')).toBeVisible()
  await page.getByRole('link', { name: 'Report' }).click()
  await expect(page.getByText('Daily report')).toBeVisible()
  await button(page, 'Sign out').click()
  await button(page.getByRole('dialog'), 'Sign out').click()
  await expect(page.getByLabel('Passcode')).toBeVisible()
  expect(state.signedIn).toBe(false)
})

test('issue once, share QR, escape and reopen from search', async ({ page }, testInfo) => {
  const state = await mockClinic(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(desk)
  await button(page, 'Add to queue').click()
  await expect(page.locator('input[aria-invalid=true]')).toHaveCount(2)
  await page.getByLabel('Patient name').fill('Sample Visitor')
  await page.locator('input[type=tel]').fill('0000000199')
  await button(page, 'Add to queue').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('img')).toHaveAttribute('src', /^data:image\/png/)
  await expect(dialog.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa.me\//,
  )
  await expect(dialog.getByRole('link', { name: 'SMS' })).toHaveAttribute('href', /^sms:/)
  await expect(dialog).toContainText('#61')
  await expect(button(page, 'Close')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(button(dialog, 'Done')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('Patient name')).toBeFocused()
  await page.getByRole('searchbox').fill('199')
  await page.locator('.queue-row').click()
  await expect(dialog.getByRole('img')).toHaveAttribute('src', /^data:image\/png/)
  await page.screenshot({ path: testInfo.outputPath('handoff-390.png') })
  await button(dialog, 'Done').click()
  expect(state.calls.filter((s) => s === 'POST tokens')).toHaveLength(1)
})

test('confirm next, no show, undo, restore missed patient after two others', async ({
  page,
}) => {
  const state = await mockClinic(page)
  await page.goto(desk)
  await button(page, 'Finish & call next').click()
  await page.keyboard.press('Escape')
  expect(state.calls).not.toContain('POST call-next')
  await button(page, 'Finish & call next').click()
  await button(page.getByRole('dialog'), 'Finish & call next').click()
  await expect(page.locator('.current')).toContainText('#43')
  await button(page, 'No show').click()
  await button(page, 'Undo').click()
  await expect(page.locator('.next')).toContainText('#43')
  await button(page, 'Call next').click()
  await expect(page.locator('.current')).toContainText('#43')
  await page.getByRole('button', { name: /No shows/ }).click()
  await button(page, 'Back to queue').first().click()
  await button(page, '2').click()
  await expect(
    page.getByRole('status').filter({ hasText: '#13 back in queue · 2 patients ahead' }),
  ).toBeVisible()
  expect(state.calls).toContain('PATCH tokens/test-13/push-back')
  expect(state.calls).toContain('PATCH tokens/test-43/restore')
  await page.getByRole('button', { name: /Waiting/ }).click()
  await expect(page.locator('.queue-row').nth(2)).toContainText('#13')
})

test('completion, follow-up validation, failed save and retry', async ({ page }) => {
  const state = await mockClinic(page, { fail: 'tokens/test-42/follow-up' })
  await page.goto(desk)
  await button(page, 'Done').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Other number of days').fill('400')
  await expect(button(dialog, 'Schedule follow-up')).toBeDisabled()
  await button(dialog, '15d').click()
  await dialog.getByLabel(/Doctor/).fill('Test note')
  await button(dialog, 'Schedule follow-up in 15 days').click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  state.fail = null
  await expect(dialog.getByLabel(/Doctor/)).toHaveValue('Test note')
  await button(dialog, 'Schedule follow-up in 15 days').click()
  await expect(dialog).toHaveCount(0)
  await expect(button(page, 'Undo')).toHaveCount(0)
})

test('follow-ups cancel and complete only after confirmation', async ({ page }) => {
  const state = await mockClinic(page)
  await page.goto(desk + '/follow-ups')
  await button(page, 'Cancel').first().click()
  await button(page, 'Go back').click()
  expect(state.visits).toHaveLength(4)
  await button(page, 'Cancel').first().click()
  await button(page, 'Cancel follow-up').click()
  await expect(page.getByText('Follow-up cancelled.')).toBeVisible()
  await button(page, 'Came back').first().click()
  await button(page, 'Record return').click()
  await expect(page.getByText('Return visit recorded.')).toBeVisible()
  expect(state.visits).toHaveLength(2)
})

test('report filters and exports all visits', async ({ page }) => {
  await mockClinic(page)
  await page.goto(desk + '/today')
  await button(page, 'No show').click()
  await expect(page.locator('.report-row')).toHaveCount(2)
  await button(page, 'Still open').click()
  await expect(page.locator('.report-row')).toHaveCount(19)
  const download = page.waitForEvent('download')
  await button(page, 'Export all as CSV').click()
  const stream = await (await download).createReadStream()
  let csv = ''
  for await (const chunk of stream) csv += chunk
  expect(csv.trim().split('\n')).toHaveLength(61)
})

test('120 patients, true position in search and name wrapping', async ({ page }) => {
  const state = await mockClinic(page, { count: 120 })
  state.tokens[119].patient_name = 'A'.repeat(80)
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto(desk)
  const rows = page.locator('.queue-row')
  await expect(rows).toHaveCount(25)
  await button(page, 'Show all 78 waiting').click()
  await expect(rows).toHaveCount(78)
  await page.getByRole('searchbox').fill('#120')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('77 ahead')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('searchbox').fill('not here')
  await button(page, 'Clear search').click()
  await expect(rows).toHaveCount(78)
})

test('empty queue and disabled calls', async ({ page }) => {
  await mockClinic(page, { count: 0 })
  await page.goto(desk)
  await expect(page.getByText('No patients waiting')).toBeVisible()
  await expect(button(page, 'Call next')).toBeDisabled()
  await expect(button(page, 'Add to queue')).toBeEnabled()
})

test('cold start, errors, retry and failed optimistic update', async ({ page }) => {
  const state = await mockClinic(page, { fail: 'queue/today', delay: 180 })
  await page.goto(desk)
  await expect(page.getByText('Checking your session…')).toBeVisible()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText('No patients waiting')).toHaveCount(0)
  state.fail = 'tokens/test-42/no-show'
  state.delay = 0
  await button(page, 'Try again').click()
  await button(page, 'No show').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('.current')).toContainText('#42')
})

test('patient language, after closing and no stale advice on failure', async ({
  page,
}, testInfo) => {
  const state = await mockClinic(page, { late: true })
  await page.goto(patient)
  await expect(page.getByText('Ask the desk')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 700 })
  await button(page, 'हिन्दी').click()
  await expect(page.getByText('काउंटर पर पूछें')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('hindi-320.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await button(page, 'English').click()
  state.fail = 'tokens/test-45'
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText('Ask the desk')).toHaveCount(0)
})

test('board lookup, privacy, clear and TV mode', async ({ page }) => {
  const state = await mockClinic(page)
  await page.goto('/board/demo')
  await page.getByLabel('Check your token').fill('45')
  await button(page, 'Check').click()
  await expect(page.getByText(/patients ahead/)).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText(state.tokens[44].patient_name)
  await button(page, 'Clear').click()
  await page.getByLabel('Check your token').fill('99')
  await button(page, 'Check').click()
  await expect(page.getByText(/No token/)).toBeVisible()
  await button(page, 'Enter TV mode').click()
  await expect(page.locator('footer')).toHaveCount(0)
  await expect(page.locator('.board-figure')).toHaveText('#42')
  await button(page, 'Exit TV mode').click()
  await expect(page.locator('footer')).toBeVisible()
})
test('temporary 503 retries safely without guessing a board number', async ({ page }) => {
  const state = await mockClinic(page, { sleep: 'board' })
  await page.goto('/board/demo')
  await expect(page.getByText('Reconnecting')).toBeVisible()
  await expect(page.locator('.board-figure')).toHaveText('#42')
  expect(state.calls).toEqual(['GET board', 'GET board'])
})

test('network failure during registration does not replay a POST', async ({ page }) => {
  await mockClinic(page)
  let submissions = 0
  await page.route('**/api/clinics/demo/tokens', (route) => {
    submissions++
    return route.abort()
  })
  await page.goto(desk)
  await page.getByLabel('Patient name').fill('Sample Visitor')
  await page.locator('input[type=tel]').fill('0000000199')
  await button(page, 'Add to queue').click()
  await expect(page.getByRole('alert')).toContainText('Cannot reach')
  expect(submissions).toBe(1)
  await expect(page.getByLabel('Patient name')).toHaveValue('Sample Visitor')
})

test('polling follows proximity and stops on completion', async ({ page }) => {
  const state = await mockClinic(page, { ahead: 41 })
  await page.clock.install()
  await page.goto(patient)
  await expect(page.getByText('41 patients ahead of you')).toBeVisible()
  await page.clock.fastForward(90000)
  expect(state.calls).toHaveLength(1)
  state.ahead = 1
  await page.clock.fastForward(30000)
  await expect(page.getByText('1 patient ahead of you')).toBeVisible()
  state.status = 'in_progress'
  await page.clock.fastForward(10000)
  await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible()
  state.status = 'done'
  await page.clock.fastForward(10000)
  await expect(page.getByRole('heading', { name: 'Completed' })).toBeVisible()
  await page.clock.fastForward(180000)
  expect(state.calls).toHaveLength(4)
})

test('a changed queue invalidates an open call confirmation', async ({ page }) => {
  const state = await mockClinic(page)
  await page.clock.install()
  await page.goto(desk)
  await button(page, 'Finish & call next').click()
  state.tokens[42].status = 'no_show'
  await page.clock.fastForward(9000)
  await button(page, 'Review queue').click()
  expect(state.calls).not.toContain('POST call-next')
  await expect(page.locator('.next')).toContainText('#44')
})
test('expired session returns to gate without keeping patient details', async ({ page }) => {
  const state = await mockClinic(page)
  await page.clock.install()
  await page.goto(desk)
  await expect(page.locator('.current')).toContainText('#42')
  state.signedIn = false
  await page.clock.fastForward(9000)
  await expect(page.getByLabel('Passcode')).toBeVisible()
  await expect(page.locator('.queue-row')).toHaveCount(0)
})

test('missed turns stop polling and stale links show recovery text', async ({ page }) => {
  const state = await mockClinic(page, { status: 'no_show' })
  await page.clock.install()
  await page.goto(patient)
  await expect(page.getByText(/rejoin the queue/)).toBeVisible()
  await page.clock.fastForward(150000)
  expect(state.calls).toHaveLength(1)
  await page.goto('/q/demo/missing')
  await expect(page.getByRole('alert')).toContainText('Token not found')
  await expect(page.locator('.my-token')).toHaveCount(0)
})

test('the board ignores a slow earlier lookup and hides all names', async ({ page }) => {
  const state = await mockClinic(page)
  await page.goto('/board/demo')
  await expect(page.locator('.board-figure')).toHaveText('#42')
  const slowUrl = '**/api/clinics/demo/board?token=44'
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await page.route(slowUrl, async (route) => {
    await gate
    await route.fallback()
  })
  await page.getByLabel('Check your token').fill('44')
  const slowRequest = page.waitForRequest(slowUrl)
  await button(page, 'Check').click()
  const first = await slowRequest
  try {
    await page.getByLabel('Check your token').fill('45')
    await button(page, 'Check').click()
    await expect(page.locator('.result')).toContainText('#45')
    await expect.poll(() => first.failure()?.errorText).toContain('ABORTED')
  } finally {
    release()
  }
  expect(await first.response()).toBeNull()
  await expect(page.locator('.result')).toContainText('#45')
  const content = await page.getByRole('main').innerText()
  for (const t of state.tokens) {
    expect(content).not.toContain(t.patient_name)
    expect(content).not.toContain(t.patient_phone)
  }
})

test('the desk explains maintenance and disables edits while keeping existing visits visible', async ({ page }) => {
  const state = await mockClinic(page, { readOnly: true })
  await page.goto(desk)
  await expect(page.getByRole('alert')).toContainText('migration 007')
  await expect(button(page, 'Calls paused')).toBeDisabled()
  await expect(button(page, 'Add to queue')).toBeDisabled()
  await expect(page.getByLabel('Patient name')).not.toBeEditable()
  await page.goto(desk + '/follow-ups')
  await expect(page.getByRole('alert')).toContainText('read only')
  await expect(button(page, 'Came back').first()).toBeDisabled()
  expect(state.calls.every((call) => call.startsWith('GET '))).toBe(true)
})
