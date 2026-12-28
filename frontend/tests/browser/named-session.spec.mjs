import { test, expect } from '@playwright/test'
import { mockClinic } from './clinic.mjs'

async function signIn(page, seconds) {
  const state = await mockClinic(page)
  await page.clock.install()
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          username: 'desk.test',
          via: 'named',
          role: 'reception',
          idle_seconds: seconds,
        },
      },
    }),
  )
  await page.goto('/staff/demo')
  await expect(page.getByLabel('Patient name')).toBeVisible()
  return state
}

test('an idle named desk clears local patient data even when the network goes away', async ({
  page,
}) => {
  const state = await signIn(page, 20)
  await page.route('**/api/**', (route) => route.abort())
  await page.clock.fastForward(21000)
  await expect(page.getByLabel('Staff ID')).toBeVisible()
  await expect(page.getByLabel('Patient name')).toHaveCount(0)
  expect(state.calls).not.toContain('POST auth/active')
})

test('an old tab locks on an identity mismatch without reloading as the new operator', async ({
  page,
}) => {
  await signIn(page, 900)
  let username
  await page.route('**/api/clinics/demo/queue/today', (route) => {
    username = route.request().headers()['x-staff-id']
    return route.fulfill({
      status: 401,
      json: { success: false, named_access: true, error: 'Staff account changed.' },
    })
  })
  await page.clock.fastForward(16000)
  await expect(page.getByLabel('Staff ID')).toBeVisible()
  await expect(page.getByLabel('Patient name')).toHaveCount(0)
  expect(username).toBe('desk.test')
})
