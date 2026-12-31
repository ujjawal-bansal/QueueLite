import { test, expect } from '@playwright/test'
import { mockClinic } from './clinic.mjs'

const path = '**/api/auth/session'
const desk = '/staff/demo'
const signedOut = { status: 401, json: { success: false, error: 'Not signed in' } }
const input = (page) => page.getByLabel('Passcode', { exact: true })
const signIn = (page) => page.getByRole('button', { name: 'Sign In', exact: true })
const cancel = (page) => page.getByRole('button', { name: 'Cancel sign-in' })
const records = (page) => page.getByLabel('Patient name')

async function stall(page, { signedIn = false } = {}) {
  const state = await mockClinic(page, { signedIn })
  const gate = Promise.withResolvers()
  await page.clock.install()
  await page.route(path, async (route) => route.fulfill(await gate.promise))
  await page.goto(desk)
  await expect(input(page)).toBeEditable()
  await expect(records(page)).toHaveCount(0)
  await expect(page.locator('.skeleton')).toHaveCount(0)
  return { state, respond: gate.resolve }
}

async function submit(page) {
  await input(page).fill('fixture-only')
  await signIn(page).click()
  await expect(cancel(page)).toBeVisible()
}

test('an early submit waits for shared mode and sends exactly one login', async ({ page }, info) => {
  const { state, respond } = await stall(page)
  await page.clock.fastForward(2100)
  await expect(page.getByRole('status')).toContainText('You can enter your passcode')
  await page.screenshot({ path: info.outputPath('staff-startup.png') })
  await submit(page)
  expect(state.calls).toEqual([])
  respond(signedOut)
  await expect(records(page)).toBeVisible()
  expect(state.calls.filter((call) => call === 'POST auth/login')).toHaveLength(1)
})

test('a valid session opens the desk without submitting a draft passcode', async ({ page }) => {
  const { state, respond } = await stall(page, { signedIn: true })
  await submit(page)
  respond({ json: { success: true, data: { signed_in: true, via: 'passcode', clinic_slug: 'demo' } } })
  await expect(records(page)).toBeVisible()
  expect(state.calls).not.toContain('POST auth/login')
})

test('a named clinic never receives a shared passcode while waking', async ({ page }) => {
  const { state, respond } = await stall(page)
  await submit(page)
  respond({ status: 401, json: { success: false, named_access: true } })
  await expect(page.getByLabel('Staff ID')).toBeVisible()
  await expect(page.getByLabel('Passphrase')).toHaveValue('')
  expect(state.calls).toEqual([])
})

for (const reason of ['cancel', 'hide', 'leave']) {
  test('pending sign-in is discarded on ' + reason, async ({ page }) => {
    const { state, respond } = await stall(page)
    await submit(page)
    if (reason === 'cancel') await cancel(page).click()
    if (reason === 'hide') {
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true })
        document.dispatchEvent(new Event('visibilitychange'))
      })
    }
    if (reason === 'leave') await page.getByRole('link', { name: 'QueueLite home' }).click()
    respond(signedOut)
    if (reason === 'leave') {
      await expect(page.getByText('Open queue board')).toBeVisible()
    } else {
      await expect(page.getByText('Forgot the passcode?')).toBeVisible()
      await expect(input(page)).toHaveValue('')
    }
    expect(state.calls).not.toContain('POST auth/login')
    await expect(records(page)).toHaveCount(0)
  })
}

test('a 503 followed by a stalled read automatically recovers without unlocking the desk', async ({ page }) => {
  const state = await mockClinic(page, { signedIn: false })
  await page.clock.install()
  let calls = 0
  const blocked = Promise.withResolvers()
  await page.route(path, async (route) => {
    calls++
    if (calls === 1) return route.fulfill({ status: 503, body: 'Application loading' })
    if (calls === 2) await blocked.promise
    return route.fulfill(signedOut)
  })
  const failed = page.waitForResponse(path)
  await page.goto(desk)
  await failed
  await expect(input(page)).toBeEditable()
  await page.clock.fastForward(1200)
  await expect.poll(() => calls).toBe(2)
  await page.clock.fastForward(8100)
  await page.clock.fastForward(2200)
  await expect(page.getByText('Forgot the passcode?')).toBeVisible()
  blocked.resolve()
  expect(calls).toBe(3)
  await expect(records(page)).toHaveCount(0)
  expect(state.calls).not.toContain('GET queue/today')
})

for (const [reason, reply] of [
  ['proxy rejection', { status: 401, body: 'Not available' }],
  ['invalid session', { json: { success: true, data: { signed_in: false } } }],
  ['rate limit', { status: 429, json: { success: false } }],
]) {
  test(reason + ' permits retry without sending credentials or exposing records', async ({ page }) => {
    const { state, respond } = await stall(page)
    await submit(page)
    respond(reply)
    await expect(page.getByRole('alert')).toContainText('passcode was not sent')
    await page.unroute(path)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByText('Forgot the passcode?')).toBeVisible()
    await expect(input(page)).toHaveValue('')
    expect(state.calls).not.toContain('POST auth/login')
    expect(state.calls).not.toContain('GET queue/today')
  })
}
