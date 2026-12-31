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
          signed_in: true,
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

test('shared mode still offers allow-listed Google sign-in without granting the team page', async ({
  page,
}) => {
  const state = await mockClinic(page, { signedIn: false })
  await page.route('**/api/auth/methods', (route) =>
    route.fulfill({
      json: { success: true, data: { google_client_id: 'fixture.apps.googleusercontent.com' } },
    }),
  )
  let attempts = 0
  await page.route('**/api/auth/google', (route) => {
    attempts++
    const accepted = route.request().postDataJSON().credential === 'fixture-only'
    state.signedIn = accepted
    return route.fulfill({
      status: accepted ? 200 : 401,
      json: { success: accepted, data: { via: 'google', clinic_slug: 'demo' } },
    })
  })
  // Exercise the callback without loading an external script or using a real account.
  await page.addInitScript(() => {
    let configuration
    window.google = {
      accounts: {
        id: {
          initialize(settings) {
            configuration = settings
          },
          renderButton(container) {
            const button = document.createElement('button')
            button.textContent = 'Fixture Google account'
            button.onclick = () => configuration.callback({ credential: 'fixture-only' })
            container.replaceChildren(button)
          },
        },
      },
    }
  })
  await page.goto('/staff/demo')
  await expect(page.getByLabel('Passcode')).toBeVisible()
  await page.getByRole('button', { name: 'Fixture Google account' }).click()
  await expect(page.getByLabel('Patient name')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Team', exact: true })).toHaveCount(0)
  expect(attempts).toBe(1)
})

test('named sign-in skips shared methods and has no Google or recovery option', async ({
  page,
}) => {
  const state = await mockClinic(page, { signedIn: false })
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      status: 401,
      json: { success: false, named_access: true, error: 'Not signed in' },
    }),
  )
  await page.goto('/staff/demo')
  await expect(page.getByLabel('Staff ID')).toBeVisible()
  await expect(page.getByLabel('Passcode')).toHaveCount(0)
  await expect(page.getByText('Forgot the passcode?')).toHaveCount(0)
  await expect(page.locator('.google-signin')).toHaveCount(0)
  expect(state.calls).not.toContain('GET auth/methods')
})
