import { defineConfig } from '@playwright/test'

const port = process.env.OPD_TEST_PORT
if (port && !/^\d{1,5}$/.test(port)) throw new Error('Expected a loopback test port')
const named = port && process.env.OPD_TEST_MANAGER
export default defineConfig({
  timeout: 30000,
  testDir: named ? './tests/named' : port ? './tests/integration' : './tests/browser',
  outputDir: named ? './test-results/named' : port ? './test-results/spring' : './test-results',
  use: {
    baseURL: 'http://127.0.0.1:4178',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
    serviceWorkers: 'block',
    timezoneId: 'Asia/Kolkata',
  },
  webServer: {
    env: { VITE_API_BASE_URL: port ? 'http://127.0.0.1:' + port : '' },
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4178 --strictPort',
    url: 'http://127.0.0.1:4178',
  },
})
