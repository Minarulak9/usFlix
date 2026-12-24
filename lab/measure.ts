// Downloads one large movie in one browser and reports speed and memory.
//   node lab/measure.ts [movie.mp4]
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { clip, serve, state } from './tests/lab.ts'

const movie = process.argv[2] ?? clip('long.mp4'),
  shots = 'data/lab/shots/',
  lab = await serve(4399, movie),
  profile = mkdtempSync(join(tmpdir(), 'usflix-profile-')),
  // A normal profile, because private windows keep stored files in memory.
  browser = await chromium.launchPersistentContext(profile, { channel: 'chrome', viewport: { width: 1280, height: 860 } }),
  page = await browser.newPage()
const memory = () => {
  const out = execFileSync(
    'powershell',
    ['-NoProfile', '-Command', "(Get-Process usflix-helper | Sort-Object StartTime | Select-Object -Last 1).PeakWorkingSet64"],
    { encoding: 'utf8' },
  )
  return Math.round(Number(out) / 1e6)
}
try {
  await page.goto(lab.link)
  await page.getByRole('button', { name: /Download & Watch/ }).waitFor()
  await page.screenshot({ path: shots + 'start.png' })
  await page.getByRole('button', { name: /Download & Watch/ }).click()
  const from = Date.now()
  await page.getByRole('button', { name: 'Start the movie' }).click()
  await page.getByText('Playing while it downloads').waitFor({ timeout: 25000 })
  await page.getByRole('button', { name: 'Jump ahead' }).click()
  await page.locator('.facts', { hasText: 'Jump ahead took' }).waitFor({ timeout: 40000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: shots + 'watching.png' })
  const heap = await page.evaluate(() => Math.round((performance as any).memory.usedJSHeapSize / 1e6))
  const peak = memory()
  await page.getByText(/Comparing every byte|Complete and identical/).waitFor({ timeout: 400000 })
  const seconds = (Date.now() - from) / 1000
  await page.getByText('Complete and identical').waitFor({ timeout: 120000 })
  const now = await state(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: shots + 'phone.png', fullPage: false })
  console.log({
    megabytes: Math.round(statSync(movie).size / 1e6),
    minutes: Math.round(now.duration / 60),
    seconds: Math.round(seconds),
    megabytesPerSecond: Math.round(statSync(movie).size / 1e6 / seconds),
    verifySeconds: Math.round((Date.now() - from) / 1000 - seconds),
    pageHeapMB: heap,
    helperPeakMB: Math.max(peak, memory()),
    stillPlaying: !now.paused,
  })
  console.log((await page.locator('#step4 .facts').innerText()).replace(/\n+/g, ' '))
} catch (err) {
  console.log(await page.locator('.step.open').innerText(), lab.log().replace(/#k+/g, ''))
  throw err
} finally {
  await browser.close()
  await lab.stop()
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
