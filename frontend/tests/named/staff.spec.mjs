import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const link = (page, name) => page.getByRole('link', { name, exact: true })
const desk = '/staff/test-clinic'
const username = 'desk.asha'

async function checkAccess(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect.soft(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
}

test('manager and receptionist use separate sessions, an audited register and revocable access', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(65000)
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Kolkata',
    serviceWorkers: 'block',
  })
  const reception = await context.newPage()
  const errors = []
  for (const screen of [page, reception]) {
    screen.on('pageerror', (e) => errors.push(e.message))
    await screen.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (
        url.hostname !== '127.0.0.1' ||
        !['4178', process.env.OPD_TEST_PORT].includes(url.port)
      )
        return route.abort()
      return route.continue()
    })
    await screen.clock.setFixedTime(new Date('2026-08-28T05:00:00Z'))
  }
  await page.goto(desk)
  await expect(page.getByLabel('Staff ID')).toBeVisible()
  await checkAccess(page)
  await page.getByLabel('Staff ID').fill(process.env.OPD_TEST_MANAGER)
  await page.getByLabel('Passphrase').fill(process.env.OPD_TEST_PASSCODE)
  await button(page, 'Sign in').click()
  await link(page, 'Team').click()
  await page.getByLabel('New staff ID').fill(username)
  await button(page, 'Add staff').click()
  const setup = page.locator('.setup-code')
  await expect(setup).toBeVisible()
  const code = await setup.textContent()
  await button(page.getByRole('dialog'), 'Done').click()
  await expect(page.getByText('Awaiting setup')).toBeVisible()
  await reception.goto(new URL(desk, page.url()).href)
  await button(reception, 'Use a setup or reset code').click()
  await checkAccess(reception)
  await reception.getByLabel('Staff ID').fill(username)
  await reception.getByLabel('Setup code', { exact: true }).fill(code)
  await reception.getByLabel('New passphrase').fill('synthetic receptionist')
  await reception.getByLabel('Confirm passphrase').fill('synthetic receptionist')
  await button(reception, 'Activate and sign in').click()
  await expect(reception.getByLabel('Patient name')).toBeVisible()
  await expect(link(reception, 'Team')).toHaveCount(0)
  await expect(link(reception, 'Report')).toHaveCount(0)
  await expect(button(reception, 'Close registration')).toHaveCount(0)
  await expect(button(reception, 'Pause for 15 min')).toBeVisible()
  await reception.getByLabel('Patient name').fill('Synthetic Visitor')
  await reception.locator('input[type=tel]').fill('0000000001')
  await button(reception, 'Add to queue').click()
  await expect(reception.getByRole('dialog')).toContainText('#1')
  await button(reception, 'Close').click()
  await reception.goto(new URL(desk + '/today', page.url()).href)
  await expect(reception).toHaveURL(new URL(desk, page.url()).href)
  await expect(reception.getByLabel('Patient name')).toBeVisible()

  await link(page, 'Report').click()
  await expect(page.getByText('Synthetic Visitor')).toBeVisible()
  const downloading = page.waitForEvent('download')
  await button(page, 'Export all as CSV').click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/\.csv$/)
  await download.delete()
  await link(page, 'Team').click()
  await expect(page.getByText('Active', { exact: true })).toBeVisible()
  const events = page.locator('.activity-log')
  await expect(events).toContainText('Issued token')
  await expect(events).toContainText('Requested CSV export')
  await expect(events).not.toContainText('Synthetic Visitor')
  await expect(events).not.toContainText('0000000001')
  expect((await page.locator('body').innerText()).includes(code)).toBe(false)
  await checkAccess(page)
  for (const width of [320, 390, 768, 941, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    expect
      .soft(await page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width)
  }
  await page.screenshot({ path: info.outputPath('staff.png'), animations: 'disabled' })
  await button(page, 'Disable').click()
  await button(page, 'Disable account').click()
  await expect(page.getByText('Disabled', { exact: true })).toBeVisible()
  await reception.reload()
  await expect(reception.getByLabel('Staff ID')).toBeVisible()
  await expect(reception.getByLabel('Patient name')).toHaveCount(0)
  await button(page, 'Sign out').click()
  await button(page.getByRole('dialog'), 'Sign out').click()
  await expect(page.getByLabel('Staff ID')).toBeVisible()
  expect(errors).toEqual([])
  await context.close()
})
