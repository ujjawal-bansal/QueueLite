import { test, expect } from '@playwright/test'
import { mockClinic } from './clinic.mjs'

const desk = '/staff/demo'
const button = (page, name) => page.getByRole('button', { name, exact: true })
const dialog = (page) => page.getByRole('dialog')

// The desks see the same clinic records through independent request logs,
// browser contexts and polling clocks. No real backend is involved.
async function pair(page, browser, path = desk) {
  const other = await browser.newPage({
    baseURL: test.info().project.use.baseURL,
    serviceWorkers: 'block',
  })
  const a = await mockClinic(page)
  const b = await mockClinic(other, { tokens: a.tokens, visits: a.visits })
  await Promise.all(
    [page, other].map(async (tab) => {
      await tab.clock.install()
      await tab.goto(path)
      await expect(
        tab.locator(path === desk ? '.current' : '.follow-up-row').first(),
      ).toBeVisible()
    }),
  )
  return { other, a, b }
}

async function register(page, name = 'Example Visitor') {
  await page.getByLabel('Patient name').fill(name)
  await page.locator('input[type=tel]').fill('8000000000')
  await button(page, 'Add to queue').click()
  await expect(dialog(page)).toBeVisible()
}

test('two desks confirming the same call cannot advance an already updated queue', async ({
  page,
  browser,
}, testInfo) => {
  const { other, a, b } = await pair(page, browser)
  await page.setViewportSize({ width: 390, height: 844 })
  for (const tab of [page, other]) await button(tab, 'Finish & call next').click()
  await button(dialog(other), 'Finish & call next').click()
  await expect(other.locator('.current')).toContainText('#43')
  await expect(other.locator('button.call')).toBeEnabled()
  await button(dialog(page), 'Finish & call next').click()
  await expect(page.locator('button.call')).toBeEnabled()
  expect(a.calls).not.toContain('POST call-next')
  expect(b.calls.filter((x) => x === 'POST call-next')).toHaveLength(1)
  await expect(page.locator('.current')).toContainText('#43')
  await expect(page.getByRole('alert')).toContainText('Queue changed')
  await page.screenshot({ path: testInfo.outputPath('shared-call-390.png') })
  await other.close()
})

test('the desk cannot mark a completed visit as missed', async ({ page, browser }) => {
  const { other, a } = await pair(page, browser)
  await button(other, 'Done').click()
  await expect(dialog(other)).toBeVisible()
  await button(page, 'No show').click()
  await expect(page.locator('button.call')).toBeEnabled()
  expect(a.calls).not.toContain('PATCH tokens/test-42/no-show')
  expect(a.tokens[41].status).toBe('done')
  await expect(page.locator('.current')).toContainText('Between visits')
  await other.close()
})

test('new registration sees an active match created on another desk before the poll', async ({
  page,
  browser,
}, testInfo) => {
  const { other, a } = await pair(page, browser)
  await register(other)
  await page.setViewportSize({ width: 320, height: 720 })
  await register(page, '  example   visitor ')
  expect(a.calls).not.toContain('POST tokens')
  await expect(dialog(page)).toContainText('Token #61')
  await expect(button(dialog(page), 'Issue another token')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.screenshot({ path: testInfo.outputPath('shared-registration-320.png') })
  await button(dialog(page), 'Review token #61').click()
  await expect(dialog(page).getByRole('img')).toBeVisible()
  await button(dialog(page), 'Done').click()
  await button(page, 'Add to queue').click()
  await button(dialog(page), 'Issue another token').click()
  await expect(dialog(page)).toContainText('Token #62')
  expect(a.calls.filter((x) => x === 'POST tokens')).toHaveLength(1)
  await other.close()
})

test('different family members sharing a phone can each get a token', async ({ page }) => {
  const state = await mockClinic(page)
  await page.goto(desk)
  await register(page)
  await button(dialog(page), 'Done').click()
  await register(page, 'Another Visitor')
  await expect(dialog(page)).toContainText('Token #62')
  expect(state.calls.filter((x) => x === 'POST tokens')).toHaveLength(2)
})

test('a second return action cannot move a patient already restored by another desk', async ({
  page,
  browser,
}) => {
  const { other, a } = await pair(page, browser)
  for (const tab of [page, other]) {
    await tab.getByRole('button', { name: /No shows/ }).click()
    await button(tab, 'Back to queue').first().click()
  }
  await button(other, '2').click()
  await expect(other.getByText(/back in queue · 2 patients ahead/)).toBeVisible()
  await button(page, '3').click()
  await expect(page.locator('button.call')).toBeEnabled()
  expect(a.calls).not.toContain('PATCH tokens/test-13/push-back')
  await expect(page.getByRole('alert')).toContainText('Queue changed')
  await other.close()
})

test('a changed follow-up cannot be closed twice', async ({ page, browser }) => {
  const { other, a } = await pair(page, browser, desk + '/follow-ups')
  await button(page, 'Cancel').first().click()
  await button(other, 'Came back').first().click()
  await button(dialog(other), 'Record return').click()
  await expect(other.getByText('Return visit recorded.')).toBeVisible()
  await button(dialog(page), 'Cancel follow-up').click()
  await expect(page.getByRole('alert')).toBeVisible()
  expect(a.calls).not.toContain('PATCH follow-ups/test-1/cancel')
  await expect(page.locator('.follow-up-row')).toHaveCount(3)
  await other.close()
})

test('if verification fails, no call is sent and the last list remains visible', async ({
  page,
}) => {
  const state = await mockClinic(page)
  await page.goto(desk)
  await button(page, 'Finish & call next').click()
  state.fail = 'queue/today'
  await button(dialog(page), 'Finish & call next').click()
  await expect(page.getByRole('alert')).toContainText('No change was sent')
  await expect(page.locator('.current')).toContainText('#42')
  expect(state.calls).not.toContain('POST call-next')
  state.fail = null
  await button(page, 'Refresh queue').click()
  await expect(page.locator('button.call')).toBeEnabled()
})

test('a lost status reply cannot replay over a newer action', async ({ page }) => {
  const state = await mockClinic(page)
  await page.clock.install()
  let writes = 0
  await page.route('**/tokens/test-42/no-show', (route) => {
    writes++
    state.tokens[41].status = 'waiting'
    return route.abort()
  })
  await page.goto(desk)
  await button(page, 'No show').click()
  await expect.poll(() => writes).toBe(1)
  await page.clock.fastForward(2100)
  await expect(page.getByRole('alert')).toBeVisible()
  expect(writes).toBe(1)
})

test('undo cannot restore a token that has since been called in again', async ({ page }) => {
  const state = await mockClinic(page)
  await page.goto(desk)
  await button(page, 'No show').click()
  await expect(button(page, 'Undo')).toBeVisible()
  state.tokens[41].status = 'in_progress'
  await button(page, 'Undo').click()
  await expect(page.locator('button.call')).toBeEnabled()
  expect(state.calls).not.toContain('PATCH tokens/test-42/restore')
  await expect(page.locator('.current')).toContainText('#42')
})

test('a scheduled visit cannot be overwritten by the follow-up dialog on a stale desk', async ({
  page,
}) => {
  const state = await mockClinic(page)
  await page.goto(desk)
  await button(page, 'Done').click()
  await button(dialog(page), '15d').click()
  Object.assign(state.tokens[41], {
    follow_up_status: 'scheduled',
    follow_up_due_on: '2027-01-03',
  })
  await button(dialog(page), 'Schedule follow-up in 15 days').click()
  await expect(dialog(page).getByRole('alert')).toContainText('changed')
  expect(state.calls).not.toContain('POST tokens/test-42/follow-up')
})

test('custom intervals keep invalid input intact and explain a later follow-up', async ({
  page,
}, testInfo) => {
  const state = await mockClinic(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(desk)
  await button(page, 'Done').click()
  const days = dialog(page).getByLabel('Other number of days')
  for (const value of ['1.5', '-7', '1000', '3 weeks', '0', '366']) {
    await days.fill(value)
    await expect(days).toHaveValue(value)
    await expect(button(dialog(page), 'Schedule follow-up')).toBeDisabled()
  }
  await button(dialog(page), '90d').click()
  await expect(dialog(page)).toContainText('30 days before')
  await page.screenshot({ path: testInfo.outputPath('follow-up-390.png') })
  await button(dialog(page), 'Schedule follow-up in 90 days').click()
  await expect(page.locator('.success')).toContainText('2027')
  expect(state.tokens[41].follow_up_due_on).toBe('2027-03-13')
  await page.getByRole('link', { name: 'Follow-ups' }).click()
  await expect(page.locator('.page-title')).toContainText('30 days')
})

test('a changed note with the same visit ID requires a new decision', async ({ page }) => {
  const state = await mockClinic(page)
  await page.goto(desk + '/follow-ups')
  await button(page, 'Came back').first().click()
  state.visits[0].note = 'Updated test note'
  await button(dialog(page), 'Record return').click()
  await expect(page.getByText('Updated test note')).toBeVisible()
  expect(state.calls).not.toContain('PATCH follow-ups/test-1/done')
})

test('leaving the desk while verification is pending abandons the action', async ({ page }) => {
  const state = await mockClinic(page)
  await page.goto(desk)
  await expect(page.locator('.current')).toContainText('#42')
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const path = '**/api/clinics/demo/queue/today'
  await page.route(
    path,
    async (route) => {
      await gate
      await route.fallback()
    },
    { times: 1 },
  )
  const check = page.waitForRequest(path)
  await button(page, 'No show').click()
  await check
  await page.getByRole('link', { name: 'Follow-ups' }).click()
  await expect(page.locator('.follow-up-row').first()).toBeVisible()
  const result = page.waitForResponse(path)
  release()
  await result
  await page.getByRole('link', { name: 'Queue', exact: true }).click()
  await expect(page.locator('.current')).toContainText('#42')
  expect(state.calls).not.toContain('PATCH tokens/test-42/no-show')
})

test('a timed out registration check preserves the form without a late POST', async ({
  page,
}) => {
  const state = await mockClinic(page)
  await page.clock.install()
  await page.goto(desk)
  await page.getByLabel('Patient name').fill('Example Visitor')
  await page.locator('input[type=tel]').fill('8000000000')
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const path = '**/api/clinics/demo/queue/today'
  await page.route(
    path,
    async (route) => {
      await gate
      await route.fallback()
    },
    { times: 1 },
  )
  const check = page.waitForRequest(path)
  await button(page, 'Add to queue').click()
  await check
  await page.clock.fastForward(8100)
  await expect(page.getByRole('alert')).toContainText('No change was sent')
  await expect(page.getByLabel('Patient name')).toHaveValue('Example Visitor')
  await expect(button(page, 'Add to queue')).toBeEnabled()
  release()
  await page.clock.fastForward(9000)
  await expect
    .poll(() => state.calls.filter((s) => s === 'GET queue/today').length)
    .toBeGreaterThan(1)
  expect(state.calls).not.toContain('POST tokens')
})

test('an unrelated arrival keeps the call valid and verification adds one read for 120 visits', async ({
  page,
}) => {
  const state = await mockClinic(page, { count: 119 })
  await page.clock.install()
  await page.goto(desk)
  await button(page, 'Finish & call next').click()
  state.tokens.push({ ...state.tokens.at(-1), id: 'test-120', token_number: 120 })
  const check = page.waitForResponse('**/api/clinics/demo/queue/today')
  await button(dialog(page), 'Finish & call next').click()
  await expect(page.locator('.current')).toContainText('#43')
  await expect(page.getByRole('button', { name: 'Waiting 77' })).toBeVisible()
  expect(state.calls).toEqual([
    'GET auth/session',
    'GET queue/today',
    'GET queue/today',
    'POST call-next',
  ])
  const data = await (await check).body()
  console.log('Synthetic verification bytes', data.length)
})

test('a race after verification pauses the desk if the clinic calls a different number', async ({
  page,
}) => {
  const state = await mockClinic(page)
  await page.route('**/api/clinics/demo/call-next', (route) => {
    state.tokens[42].status = 'no_show'
    return route.fallback()
  })
  await page.goto(desk)
  await button(page, 'Finish & call next').click()
  await button(dialog(page), 'Finish & call next').click()
  await expect(page.getByRole('alert')).toContainText('#44')
  await expect(page.locator('button.call')).toBeDisabled()
  await button(page, 'Refresh queue').click()
  await expect(page.locator('.current')).toContainText('#44')
  expect(state.calls.filter((x) => x === 'POST call-next')).toHaveLength(1)
})

test('a short waiting list reports the actual number ahead of a returning patient', async ({
  page,
}) => {
  await mockClinic(page, { count: 43 })
  await page.goto(desk)
  await page.getByRole('button', { name: /No shows/ }).click()
  await button(page, 'Back to queue').first().click()
  await button(page, '5').click()
  await expect(page.locator('.success')).toContainText('1 patient ahead')
  await page.getByRole('button', { name: /Waiting/ }).click()
  await expect(page.locator('.queue-row').nth(1)).toContainText('#13')
})
