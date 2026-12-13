import { test, expect } from '@playwright/test'
import { mockClinic } from './clinic.mjs'

const desk = '/staff/demo'
const tracker = '/q/demo/test-45'
const button = (page, name) => page.getByRole('button', { name, exact: true })
const add = (page) => button(page, 'Add to queue')
async function fillForm(page, phone) {
  await page.getByLabel('Patient name').fill('Example Visitor')
  await page.locator('input[type=tel]').fill(phone)
}

test('a pasted +91 number uses the ten local digits for the API, SMS and WhatsApp', async ({
  page,
}) => {
  const state = await mockClinic(page)
  await page.goto(desk)
  await fillForm(page, '+91 80000-00000')
  await add(page).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  expect(state.tokens.at(-1).patient_phone).toBe('8000000000')
  await expect(dialog.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/918000000000\?/,
  )
  await expect(dialog.getByRole('link', { name: 'SMS' })).toHaveAttribute(
    'href',
    /^sms:\+918000000000\?/,
  )
})

test('an extra digit cannot silently become another valid number', async ({ page }) => {
  const state = await mockClinic(page)
  await page.goto(desk)
  await fillForm(page, '80000000001')
  await add(page).click()
  await expect(page.locator('input[type=tel]')).toHaveAttribute('aria-invalid', 'true')
  expect(state.calls).not.toContain('POST tokens')
})

test('lost receipt after creation can be recovered without a second POST', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 720 })
  const state = await mockClinic(page)
  await page.clock.install()
  let writes = 0
  await page.route('**/api/clinics/demo/tokens', (route) => {
    writes++
    state.tokens.push({
      ...state.tokens.at(-1),
      ...route.request().postDataJSON(),
      id: 'test-61',
      token_number: 61,
    })
    return route.abort()
  })
  await page.goto(desk)
  await fillForm(page, '8000000000')
  await add(page).click()
  await expect(page.getByRole('alert')).toContainText('Cannot reach')
  await add(page).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.clock.fastForward(9000)
  const review = button(page, 'Review token #61')
  await expect(review).toBeVisible()
  await review.scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    320,
  )
  await page.screenshot({ path: testInfo.outputPath('recovered-320.png') })
  await review.click()
  await expect(page.getByRole('dialog')).toContainText('Example Visitor')
  await button(page.getByRole('dialog'), 'Done').click()
  expect(writes).toBe(1)
})

test('a lost push-back reply does not move a patient a second time', async ({ page }) => {
  await mockClinic(page)
  await page.clock.install()
  let writes = 0
  await page.route('**/tokens/test-13/push-back', (route) => {
    writes++
    return route.abort()
  })
  await page.goto(desk)
  await page.getByRole('button', { name: /No shows/ }).click()
  await button(page, 'Back to queue').first().click()
  await button(page, '2').click()
  await expect.poll(() => writes).toBe(1)
  await page.clock.fastForward(2000)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(button(page, 'Back to queue').first()).toBeDisabled()
  await page.clock.fastForward(9000)
  await expect(button(page, 'Back to queue').first()).toBeEnabled()
  expect(writes).toBe(1)
})

test('a patient can check again after the desk restores a missed turn', async ({ page }) => {
  const state = await mockClinic(page, { status: 'no_show', ahead: 1 })
  await page.clock.install()
  await page.goto(tracker)
  await expect(page.getByText(/rejoin the queue/)).toBeVisible()
  await page.clock.fastForward(120000)
  expect(state.calls).toHaveLength(1)
  state.status = 'waiting'
  await button(page, 'Check my status').click({ timeout: 2500 })
  await expect(page.getByText('1 patient ahead of you')).toBeVisible()
  state.status = 'in_progress'
  await page.clock.fastForward(10000)
  await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible()
  expect(state.calls).toHaveLength(3)
})

test('an earlier clinic day never shows a live call or travel advice', async ({ page }) => {
  const state = await mockClinic(page, { status: 'in_progress' })
  state.tokens[44].created_at = '2020-01-20T12:00:00Z'
  await page.goto(tracker)
  await expect(page.getByText('Previous visit')).toBeVisible()
  await expect(page.getByText('Your turn')).toHaveCount(0)
  await expect(page.locator('.facts')).toHaveCount(0)
  await button(page, 'हिन्दी').click()
  await expect(page.getByText('पुराना टोकन')).toBeVisible()
})

test('a lost call-next reply requires a fresh queue before another call', async ({ page }) => {
  const state = await mockClinic(page)
  await page.clock.install()
  let calls = 0
  await page.route('**/api/clinics/demo/call-next', (route) => {
    calls++
    state.tokens[41].status = 'done'
    state.tokens[42].status = 'in_progress'
    return route.abort()
  })
  await page.goto(desk)
  await button(page, 'Finish & call next').click()
  await button(page.getByRole('dialog'), 'Finish & call next').click()
  await expect(page.getByRole('alert')).toContainText('may have succeeded')
  await expect(page.locator('button.call')).toBeDisabled()
  await expect(button(page, 'No show')).toBeDisabled()
  await button(page, 'Refresh queue').click()
  await expect(page.locator('.current')).toContainText('#43')
  await expect(page.locator('button.call')).toBeEnabled()
  expect(calls).toBe(1)
})

test('a missing token in a success reply leaves the form available for review', async ({
  page,
}) => {
  await mockClinic(page)
  await page.route('**/api/clinics/demo/tokens', (route) =>
    route.fulfill({ status: 201, json: { success: true, data: null } }),
  )
  await page.goto(desk)
  await fillForm(page, '8000000000')
  await add(page).click()
  await expect(page.getByRole('alert')).toContainText('A token may already exist')
  await expect(page.getByLabel('Patient name')).toHaveValue('Example Visitor')
  await expect(page.locator('.current')).toContainText('#42')
})

test('an offline tracker offers manual retry when automatic retries run out', async ({
  page,
}) => {
  await mockClinic(page)
  await page.clock.install()
  let reads = 0
  const path = '**/api/clinics/demo/tokens/test-45'
  await page.route(path, (route) => {
    reads++
    return route.abort()
  })
  await page.goto(tracker)
  for (const [i, delay] of [1000, 2000, 4000, 8000, 12000, 15000, 15000].entries()) {
    await expect.poll(() => reads).toBe(i + 1)
    await page.clock.fastForward(delay + 100)
  }
  await expect(button(page, 'Try again')).toBeVisible()
  expect(reads).toBe(8)
  await page.unroute(path)
  await button(page, 'Try again').click()
  await expect(page.locator('.my-token')).toBeVisible()
})

test('a broken refresh keeps the last list visible until a valid queue arrives', async ({
  page,
}) => {
  await mockClinic(page)
  await page.clock.install()
  await page.goto(desk)
  await expect(page.locator('.current')).toContainText('#42')
  await page.route(
    '**/api/clinics/demo/queue/today',
    (route) => route.fulfill({ json: { success: true, data: {} } }),
    { times: 1 },
  )
  await page.clock.fastForward(9000)
  await expect(page.getByRole('alert')).toContainText('Could not read the queue')
  await expect(page.locator('.current')).toContainText('#42')
  await expect(page.locator('button.call')).toBeDisabled()
  await page.clock.fastForward(9000)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.locator('button.call')).toBeEnabled()
})
