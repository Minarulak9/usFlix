// Counts late pictures on a slow phone. Not part of the normal test run.
// node tests/frames-check.mjs <movie> [slowdown] [seconds]
// Plays the movie alone on an empty page first, which shows what this PC can do at all.
import { chromium, devices } from '@playwright/test'
import { resolve } from 'node:path'
import { command, getReady, joinAs } from './helpers.mjs'
import { serve, until } from './server.mjs'

const [movie, slowdown = '6', seconds = '15'] = process.argv.slice(2)
const port = 4900 + (process.pid % 40) * 2,
  cleanup = []
const { pc } = await serve({ after: (done) => cleanup.push(done) }, port)
const browser = await chromium.launch({ channel: process.env.USFLIX_BROWSER ?? 'chrome' })

async function watch(page, name, during = async () => {}) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: +slowdown })
  await page.waitForTimeout(2500)
  const read = async () =>
    Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  const before = await read()
  await page.evaluate(() => {
    const v = document.querySelector('.frame > video') ?? document.querySelector('video')
    const seen = (window.seen = { at: [], long: [], first: 0, last: 0 })
    const next = (now, { presentedFrames, mediaTime }) => {
      seen.first ||= presentedFrames
      seen.last = presentedFrames
      seen.at.push([now, mediaTime])
      v.requestVideoFrameCallback(next)
    }
    v.requestVideoFrameCallback(next)
    new PerformanceObserver((l) => l.getEntries().forEach((e) => seen.long.push(e.duration))).observe({
      entryTypes: ['longtask'],
    })
  })
  await Promise.all([page.waitForTimeout(+seconds * 1000), during()])
  const { at, long, first, last } = await page.evaluate(() => window.seen),
    after = await read(),
    share = (key) => Math.round((100 * (after[key] - before[key])) / +seconds) + '%'
  const [a, b] = [at[0], at.at(-1)]
  console.log(
    JSON.stringify({
      name,
      picturesPerSecond: +(((last - first) * 1000) / (b[0] - a[0])).toFixed(1),
      longestGapMs: Math.round(Math.max(...at.slice(1).map((x, i) => x[0] - at[i][0]))),
      blocked: long.length + ' times, longest ' + Math.round(Math.max(0, ...long)) + ' ms',
      script: share('ScriptDuration'),
      layout: share('LayoutDuration'),
      styles: share('RecalcStyleDuration'),
      allWork: share('TaskDuration'),
    }),
  )
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
}
try {
  await pc.post('/film/path', { path: resolve(movie) })
  const phone = { ...devices['Pixel 7'], channel: undefined, defaultBrowserType: undefined }
  const plain = await browser.newPage({ viewport: phone.viewport })
  await plain.goto(pc.url)
  const { film } = await pc.room()
  await plain.setContent(`<video src="${pc.url + film.url}" muted autoplay style="width:100%">`)
  await watch(plain, 'movie alone')
  await plain.close()

  const guest = await joinAs(browser, pc, 'Ana', { viewport: { width: 800, height: 375 } })
  await getReady(guest, movie)
  await until(() =>
    command(pc, 'play').then(
      () => true,
      () => false,
    ),
  )
  await guest.waitForFunction(() => document.querySelector('.frame > video').currentTime > 0.3)
  await watch(guest, 'watching in UsFlix')
  await command(pc, 'seek', { pos: 0 })
  await watch(guest, 'touching the screen now and then', async () => {
    for (let i = 0; i < 3; i++) {
      await guest.waitForTimeout(3000)
      await guest.mouse.click(400, 80)
    }
  })
} finally {
  await browser.close()
  for (const done of cleanup.reverse()) await done()
}
