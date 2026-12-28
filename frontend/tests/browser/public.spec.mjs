import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { mockClinic } from './clinic.mjs'

const tracker = '/q/demo/test-45'
const board = '/board/demo'
const field = (page) => page.locator('#number')
const button = (page, name) => page.getByRole('button', { name, exact: true })
const figure = (page) => page.locator('.board-figure')
const lookup = (page) => page.locator('.result')
const event = (page, type) =>
  page.evaluate((name) => window.dispatchEvent(new Event(name)), type)
const poll = async (page, ms = 10000) => page.clock.fastForward(ms)
const path = '**/api/clinics/demo/tokens/test-45'

async function open(page, url, options = {}) {
  const state = await mockClinic(page, options)
  await page.clock.install()
  await page.goto(url)
  if (url === board) await expect(figure(page)).toHaveText('#42')
  else await expect(page.locator('.my-token')).toBeVisible()
  return state
}

async function check(page, value) {
  await field(page).fill(value)
  await button(page, 'Check').click()
}

test('a phone going offline immediately hides travel advice and resumes once online', async ({
  page,
}, info) => {
  const state = await open(page, tracker, { ahead: 41 })
  await expect(page.getByText(/41 patients/)).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await event(page, 'offline')
  await expect(page.getByRole('alert')).toContainText('Last known token')
  await expect(page.locator('.facts')).toHaveCount(0)
  await expect(page.locator('.my-token')).toContainText('#45')
  await page.screenshot({ path: info.outputPath('offline-390.png') })
  await poll(page, 180000)
  expect(state.calls).toHaveLength(1)
  state.status = 'in_progress'
  await event(page, 'online')
  await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(state.calls).toHaveLength(2)
  await poll(page)
  await expect.poll(() => state.calls.length).toBe(3)
})

test('the board marks the last call stale immediately and refreshes when reconnected', async ({
  page,
}) => {
  const state = await open(page, board)
  await event(page, 'offline')
  await expect(page.getByRole('heading', { name: 'Last shown' })).toBeVisible()
  await expect(page.getByText('Live board')).toHaveCount(0)
  await expect(page.getByText(/Please go in/)).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('1:00 pm')
  await poll(page, 35000)
  expect(state.calls).toHaveLength(1)
  state.tokens[41].status = 'done'
  state.tokens[42].status = 'in_progress'
  await event(page, 'online')
  await expect(figure(page)).toHaveText('#43')
  expect(state.calls).toHaveLength(2)
})

test('expired and revoked links stop polling and clear a previously displayed identity', async ({
  page,
}) => {
  const state = await open(page, tracker)
  const item = state.tokens.splice(44, 1)[0]
  await poll(page)
  await expect(page.getByRole('alert')).toContainText('Token not found')
  await expect(page.locator('.my-token')).toHaveCount(0)
  await poll(page, 120000)
  await event(page, 'online')
  expect(state.calls).toHaveLength(2)
  state.tokens.push(item)
  await button(page, 'Try again').click()
  await expect(page.locator('.my-token')).toBeVisible()
})

test('a response for another visit never replaces the displayed ticket', async ({ page }) => {
  await open(page, tracker)
  await page.route(path, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          clinic: { slug: 'demo' },
          current_token_number: 46,
          token: {
            id: 'test-46',
            token_number: 46,
            patient_name: 'Wrong visitor',
            status: 'in_progress',
            created_at: '2026-12-13T05:00:00Z',
          },
        },
      },
    }),
  )
  await poll(page)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('.my-token')).toContainText('#45')
  await expect(page.getByText(/Wrong visitor|Your turn/)).toHaveCount(0)
})

test('a stalled tracker response cannot leave a live call on screen indefinitely', async ({
  page,
}) => {
  const state = await open(page, tracker, { status: 'in_progress' })
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await page.route(
    path,
    async (route) => {
      await gate
      await route.fallback()
    },
    { times: 1 },
  )
  const request = page.waitForRequest(path)
  await poll(page)
  await request
  await poll(page, 15500)
  try {
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByText(/Please go in/)).toHaveCount(0)
    state.status = 'done'
    await button(page, 'Try again').click()
    await expect(page.getByRole('heading', { name: 'Completed' })).toBeVisible()
  } finally {
    release()
  }
})

test('incomplete board data preserves the last confirmed number without advertising a live call', async ({
  page,
}) => {
  await open(page, board)
  await page.route(
    '**/api/clinics/demo/board',
    (route) => route.fulfill({ json: { success: true, data: {} } }),
    { times: 1 },
  )
  await poll(page)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(figure(page)).toHaveText('#42')
  await expect(page.getByText('Live board')).toHaveCount(0)
  await button(page, 'Try again').click()
  await expect(page.getByText('Live board')).toBeVisible()
})

test('editing a number removes the old lookup and rejects ambiguous numbers', async ({
  page,
}) => {
  const state = await open(page, board)
  await check(page, '45')
  await expect(lookup(page)).toContainText('#45')
  await field(page).fill('4-5')
  await expect(lookup(page)).toHaveCount(0)
  await field(page).press('Enter')
  await expect(field(page)).toHaveValue('4-5')
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('alert')).toBeVisible()
  await check(page, '12345')
  await expect(lookup(page)).toContainText('No token #12345 today')
  expect(state.calls.every((call) => call === 'GET board')).toBe(true)
})

test('TV mode forgets the previous lookup and stops querying that number', async ({ page }) => {
  await open(page, board)
  const urls = []
  page.on('request', (request) => {
    if (request.url().includes('/demo/board')) urls.push(request.url())
  })
  await check(page, '45')
  await expect(lookup(page)).toContainText('#45')
  await button(page, 'Enter TV mode').click()
  await expect(page.locator('.tv')).toBeVisible()
  await poll(page, 11000)
  await button(page, 'Exit TV mode').click()
  await expect(field(page)).toHaveValue('')
  await expect(lookup(page)).toHaveCount(0)
  expect(urls.filter((url) => url.includes('token=45'))).toHaveLength(1)
})

test('after-closing warning is visible even with nobody ahead', async ({ page }) => {
  await open(page, tracker, { ahead: 0, late: true })
  await expect(page.getByText(/after closing/)).toBeVisible()
  await button(page, 'हिन्दी').click()
  await expect(page.getByText(/क्लिनिक बंद/)).toBeVisible()
  await page.goto(board)
  await check(page, '45')
  await expect(lookup(page)).toContainText('after closing')
})

test('a hidden board makes no reads and immediately checks for a new call on return', async ({
  page,
}) => {
  const state = await open(page, board)
  const visible = (flag) =>
    page.evaluate((x) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: x ? 'visible' : 'hidden',
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }, flag)
  await visible(false)
  await poll(page, 60000)
  expect(state.calls).toHaveLength(1)
  state.tokens[41].status = 'done'
  state.tokens[42].status = 'in_progress'
  await visible(true)
  await expect(figure(page)).toHaveText('#43')
  await poll(page)
  await expect.poll(() => state.calls.length).toBe(3)
})

test('Hindi board accepts local numerals and keeps the TV anonymous and readable', async ({
  page,
}, info) => {
  const state = await open(page, board)
  await button(page, 'हिन्दी').click({ timeout: 2000 })
  await expect(page.locator('main')).toHaveAttribute('lang', 'hi')
  await field(page).fill('#४५')
  await field(page).press('Enter')
  await expect(lookup(page)).toContainText('#45')
  await expect(lookup(page)).toContainText('मरीज़')
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
    if (width === 390)
      await page.screenshot({ path: info.outputPath('lookup-hi-390.png'), fullPage: true })
  }
  await page.setViewportSize({ width: 1920, height: 1080 })
  await button(page, 'टीवी मोड खोलें').click()
  await expect(page.locator('.tv')).toBeVisible()
  await expect(page.locator('footer')).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText(state.tokens[41].patient_name)
  await expect(page.locator('main')).not.toContainText(state.tokens[41].patient_phone)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(
    1080,
  )
  await page.screenshot({ path: info.outputPath('tv-hi-1920.png') })
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(violations.map((v) => v.id)).toEqual([])
})

test('an interrupted manual check after a missed turn stays retryable without polling', async ({
  page,
}) => {
  const state = await open(page, tracker, { status: 'no_show' })
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await page.route(
    path,
    async (route) => {
      await gate
      await route.fallback()
    },
    { times: 1 },
  )
  const pending = page.waitForRequest(path)
  await button(page, 'Check my status').click()
  await pending
  await event(page, 'offline')
  release()
  await event(page, 'online')
  await poll(page, 120000)
  await expect(button(page, 'Try again')).toBeEnabled()
  await expect(page.getByRole('alert')).toBeVisible()
  state.status = 'waiting'
  await button(page, 'Try again').click()
  await expect(page.getByText(/2 patients ahead/)).toBeVisible()
})

test('clearing a result keeps the board cadence and never revives an old lookup', async ({
  page,
}) => {
  const state = await open(page, board)
  await check(page, '45')
  await expect(lookup(page)).toContainText('#45')
  await button(page, 'Clear').click()
  await poll(page, 5000)
  expect(state.calls).toHaveLength(2)
  state.sleep = 'board'
  await check(page, '45')
  await expect(page.getByText('Reconnecting')).toBeVisible()
  await expect(lookup(page)).not.toContainText('#45')
  await check(page, '46')
  await expect(lookup(page)).toContainText('#46')
  await poll(page, 2000)
  await expect(lookup(page)).toContainText('#46')
  expect(state.calls).toHaveLength(4)
})

test('clinic server errors do not blame the connection and retry restores both entry points', async ({ page }) => {
  const state = await mockClinic(page, { fail: 'clinic' })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Clinic information is temporarily unavailable')
  await expect(page.getByRole('alert')).not.toContainText('connection')
  state.fail = null
  await button(page, 'Try again').click()
  await expect(page.getByText('Dev Eye Care', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Staff sign in' })).toHaveAttribute('href', '/staff/demo')
  await page.getByRole('link', { name: 'Open queue board' }).click()
  await expect(figure(page)).toHaveText('#42')
})

test('read-only queues keep the last call visible without sending patients to the doctor', async ({ page }) => {
  const state = await open(page, board, { readOnly: true })
  await expect(page.getByRole('alert')).toContainText('Queue updates are paused')
  await expect(page.getByRole('heading', { name: 'Last shown' })).toBeVisible()
  await expect(page.getByText(/Please go in/)).toHaveCount(0)
  await field(page).fill('45')
  await expect(button(page, 'Check')).toBeDisabled()
  state.readOnly = false
  await poll(page)
  await expect(page.getByText('Live board')).toBeVisible()
  await expect(button(page, 'Check')).toBeEnabled()
})

test('maintenance keeps private tickets readable without travel advice', async ({ page }) => {
  await open(page, tracker, { readOnly: true })
  await expect(page.getByRole('alert')).toContainText('Last known token')
  await expect(page.locator('.facts')).toHaveCount(0)
  await expect(page.locator('.my-token')).toContainText('#45')
})
