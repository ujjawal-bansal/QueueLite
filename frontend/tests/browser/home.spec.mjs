import { test, expect } from '@playwright/test'

// Exercise the production origin check with local build files and zero external traffic.
const site = 'https://queuelite.vercel.app'
test.use({ offline: true, serviceWorkers: 'block', viewport: { width: 390, height: 844 } })

async function openHome(page, respond) {
  await page.route('**/*', async (route) => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin !== site) return route.abort()
    if (pathname === '/api/clinic') return respond(route)
    if (pathname === '/') return route.fulfill({ path: 'dist/index.html' })
    if (/^\/assets\/[\w.-]+$/.test(pathname)) return route.fulfill({ path: 'dist' + pathname })
    return route.abort()
  })
  await page.goto(site)
}

const board = (page) => page.getByRole('link', { name: 'Open queue board' })
const staff = (page) => page.getByRole('link', { name: 'Staff sign in' })
const fresh = {
  success: true,
  data: { name: 'Dev Eye Care', slug: 'dev-eye-care', doctor_name: 'Updated doctor' },
}

test('first visit opens both entry points before the API responds and refreshes in place', async ({ page }, info) => {
  const response = Promise.withResolvers()
  await page.clock.install()
  await openHome(page, async (route) => route.fulfill({ json: await response.promise }))
  await expect(board(page)).toBeVisible()
  await expect(board(page)).toHaveAttribute('href', '/board/dev-eye-care')
  await expect(staff(page)).toHaveAttribute('href', '/staff/dev-eye-care')
  await expect(page.getByText('Dr. Sachin Dev')).toBeVisible()
  await expect(page.getByText('Opening the clinic…')).toHaveCount(0)
  await page.clock.fastForward(3000)
  await expect(page.getByRole('status')).toContainText('Showing saved details')
  await page.screenshot({ path: info.outputPath('home-during-startup.png'), fullPage: true })
  response.resolve(fresh)
  await expect(page.getByText('Updated doctor')).toBeVisible()
  await expect(page.getByRole('status')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Call clinic' })).toHaveCount(0)
})

test('a failed refresh keeps the links and retries without reloading the page', async ({ page }) => {
  let calls = 0
  await openHome(page, (route) => {
    calls++
    if (calls === 1) return route.fulfill({ status: 500, json: { success: false } })
    return route.fulfill({ json: fresh })
  })
  await expect(page.getByRole('alert')).toContainText('may be out of date')
  await expect(board(page)).toBeVisible()
  await expect(staff(page)).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Updated doctor')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(calls).toBe(2)
})

test('a missing clinic withdraws the saved listing and links', async ({ page }) => {
  await openHome(page, (route) => route.fulfill({ status: 404, json: { success: false } }))
  await expect(page.getByRole('alert')).toContainText('temporarily unavailable')
  await expect(board(page)).toHaveCount(0)
  await expect(staff(page)).toHaveCount(0)
  await expect(page.getByText('Dr. Sachin Dev')).toHaveCount(0)
})

test('a stalled refresh times out and allows a new request', async ({ page }) => {
  await page.clock.install()
  const stalled = Promise.withResolvers()
  let calls = 0
  await openHome(page, async (route) => {
    calls++
    if (calls === 1) await stalled.promise
    return route.fulfill({ json: fresh })
  })
  await expect.poll(() => calls).toBe(1)
  await page.clock.fastForward(76000)
  await expect(page.getByRole('alert')).toContainText('may be out of date')
  await expect(board(page)).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Updated doctor')).toBeVisible()
  stalled.resolve()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(calls).toBe(2)
})

test('opening the board during a cold start stops homepage retries and shows no cached turn', async ({ page }) => {
  let calls = 0
  await page.clock.install()
  await openHome(page, (route) => {
    calls++
    return route.fulfill({ status: 503, body: 'Application loading' })
  })
  await expect.poll(() => calls).toBe(1)
  await board(page).click()
  await expect(page).toHaveURL(site + '/board/dev-eye-care')
  await expect(page.locator('.board-figure')).toHaveText('—')
  await expect(page.getByRole('status')).toHaveText('Offline')
  const before = calls
  await page.clock.fastForward(60000)
  expect(calls).toBe(before)
})
