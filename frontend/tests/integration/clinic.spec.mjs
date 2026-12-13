import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const audit = async (page) => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect.soft(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
}
async function capture(page, info, name, width) {
  await page.setViewportSize({ width, height: width < 480 ? 900 : 1000 })
  expect
    .soft(await page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(width)
  await page.screenshot({
    path: info.outputPath(name + '.png'),
    animations: 'disabled',
    fullPage: width < 480,
  })
}
test('a private invitation, travel plan, staff arrival, pause, call and report reach Spring', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(65000)
  const visitor = await browser.newContext({
    viewport: { width: 390, height: 900 },
    timezoneId: 'Asia/Kolkata',
    serviceWorkers: 'block',
  })
  const patient = await visitor.newPage()
  const errors = []
  for (const screen of [page, patient]) {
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
  }
  await page.clock.setFixedTime(new Date('2026-08-28T05:00:00Z'))
  await page.goto('/staff/test-clinic')
  await page.getByLabel('Passcode').fill(process.env.OPD_TEST_PASSCODE)
  await page.keyboard.press('Enter')
  await button(page, 'Invite patient').click()
  const link = await page.locator('#invitation-url').inputValue()
  expect(link).toMatch(/^http:\/\/127\.0\.0\.1:4178\/join\/test-clinic#/)
  await page.keyboard.press('Escape')
  await patient.goto(link)
  await button(patient, 'हिन्दी').click()
  await patient.getByLabel('मरीज़ का नाम').fill('आशा वर्मा')
  await patient.getByLabel('मोबाइल नंबर', { exact: true }).fill('0000000098')
  await patient.getByRole('checkbox').check()
  await capture(patient, info, 'registration-hi', 390)
  await audit(patient)
  await button(patient, 'मेरा टोकन लें').click()
  await expect(patient.locator('.my-token')).toContainText('#13')
  await patient.getByLabel('यात्रा समय').fill('20')
  await expect(patient.getByRole('status')).toContainText('तक निकलें')
  await capture(patient, info, 'departure-hi', 390)
  await audit(patient)
  await capture(patient, info, 'narrow', 320)
  await page.reload()
  await expect(page.getByText('Expected arrivals (1)')).toBeVisible()
  await capture(page, info, 'reception', 1440)
  await audit(page)
  await button(page, 'Pause for 15 min').click()
  await button(page.getByRole('dialog'), 'Pause for 15 min').click()
  await expect(button(page, 'Calls paused')).toBeDisabled()
  await patient.reload()
  await expect(patient.getByText(/तक विराम/)).toBeVisible()
  await expect(patient.locator('.arrival-plan')).not.toBeVisible()
  await button(page, 'Resume calls').click()
  await button(page.getByRole('dialog'), 'Resume calls').click()
  await button(page, 'Check in').click()
  await expect(page.getByText('Expected arrivals (1)')).not.toBeVisible()
  await patient.reload()
  await expect(patient.getByText(/उपस्थिति दर्ज/)).toBeVisible()
  await expect(patient.locator('.arrival-plan')).toHaveCount(0)
  await button(page, 'Call next').click()
  await expect(page.locator('.current .who')).toContainText('#1')
  await button(page, 'Finish & call next').click()
  await button(page.getByRole('dialog'), 'Finish & call next').click()
  await expect(page.locator('.current .who')).toContainText('#2')
  await page.getByRole('link', { name: 'Report' }).click()
  await expect(page.locator('.arrival-report')).toContainText('1 of 13')
  await expect(page.locator('.arrival-report')).toContainText('23m')
  await capture(page, info, 'report', 1440)
  await audit(page)
  await visitor.close()
  expect(errors).toEqual([])
})
