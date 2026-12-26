import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import AxeBuilder from '@axe-core/playwright'
import { test, expect } from '@playwright/test'
import { mockClinic } from './clinic.mjs'

const routes = {
  desk: ['/staff/demo', '.serving-panel'],
  patient: ['/q/demo/test-45', '.my-token'],
  board: ['/board/demo', '.board-figure'],
  home: ['/', 'a[href="/board/demo"]'],
  login: ['/staff/demo', 'input[type=password]'],
  report: ['/staff/demo/today', '.report-row'],
  follow: ['/staff/demo/follow-ups', '.follow-up-row'],
  missing: ['/missing', 'h1'],
}
for (const [name, [url, selector]] of Object.entries(routes)) {
  test('layout ' + name, async ({ page }, testInfo) => {
    const errors = []
    page.on('pageerror', (e) => errors.push(e.name))
    page.on('console', (m) => {
      if (m.type() === 'error' && !(name === 'login' && m.text().includes('401')))
        errors.push(m.type())
    })
    await mockClinic(page, { signedIn: name !== 'login' })
    await page.goto(url)
    await expect(page.locator(selector).first()).toBeVisible()
    if (name === 'desk')
      await expect(page.getByText('#42', { exact: true }).first()).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const files = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((item) => new URL(item.name).pathname)
        .filter((path) => path.startsWith('/assets/')),
    )
    const sizes = { js: 0, css: 0, woff2: 0 }
    for (const path of new Set(files)) {
      const ext = path.split('.').pop()
      if (!(ext in sizes) || !/^\/assets\/[\w.-]+$/.test(path)) continue
      const file = readFileSync('dist' + path)
      sizes[ext] += ext === 'woff2' ? file.length : gzipSync(file).length
    }
    await testInfo.attach('First visit asset bytes', {
      body: JSON.stringify({ sizes, files }),
      contentType: 'application/json',
    })
    console.log('Route size', name, JSON.stringify(sizes))
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [320, 650],
      [360, 740],
      [480, 850],
      [768, 1024],
      [1280, 720],
      [1920, 1080],
      [2560, 1440],
    ]) {
      await page.setViewportSize({ width, height })
      if ([390, 1440].includes(width)) {
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze()
        expect
          .soft(violations.map((v) => [v.id, v.nodes.slice(0, 2).map((n) => n.target)]))
          .toEqual([])
      }
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
      expect.soft(scrollWidth, name + ' @ ' + width).toBeLessThanOrEqual(width)
      if ([390, 768, 1440].includes(width))
        await page.screenshot({
          path: testInfo.outputPath(name + '-' + width + '.png'),
          animations: 'disabled',
        })
    }
    expect(errors).toEqual([])
  })
}
