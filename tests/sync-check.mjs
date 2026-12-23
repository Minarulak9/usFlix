// Measures how closely two browsers stay together. Not part of the normal test run.
// node tests/sync-check.mjs <movie> [minutes]
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { slowLink } from './network.mjs'

const [movie, minutes = '20'] = process.argv.slice(2)
if (!movie) throw Error('Give the path of an MP4 longer than the test.')
const DESK = 4340,
  ROOM = 4341
const server = spawn(process.execPath, ['dist/server/main.js'], {
  env: {
    ...process.env,
    DESK_PORT: DESK,
    ROOM_PORT: ROOM,
    USFLIX_DB: ':memory:',
    USFLIX_SURPRISES: 'data/test-surprises',
    USFLIX_KEY_FILE: tmpdir() + '/usflix-no-key',
  },
  windowsHide: true,
})
await once(server.stdout, 'data')
// Roughly home Wi-Fi and a mobile network, each way.
const links = [
  await slowLink(4342, ROOM, { delay: 15, jitter: 20 }),
  await slowLink(4343, ROOM, { delay: 45, jitter: 60 }),
]
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const invites = await (await fetch('http://127.0.0.1:' + DESK + '/room')).json()
  async function open(link, port, clockError) {
    const context = await browser.newContext({
      viewport: { width: 667, height: 375 },
      isMobile: true,
      hasTouch: true,
    })
    await context.addInitScript((ms) => {
      const origin = performance.timeOrigin + ms
      Object.defineProperty(performance, 'timeOrigin', { get: () => origin })
    }, clockError)
    const page = await context.newPage()
    await page.goto(link.replace(':' + ROOM, ':' + port))
    await page.getByText('Join room').click()
    await page.locator('input[type=file]').setInputFiles(movie)
    await page.getByText('Check picture & sound').click({ timeout: 20000 })
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0)
    await page.getByText('I’m ready').click()
    return page
  }
  const a = await open(invites.host, 4342, 0)
  // Real phones never agree on the time of day.
  const b = await open(invites.guest, 4343, 90000)
  await a.getByText('Start together').click()
  for (const p of [a, b])
    await p.waitForFunction(
      () => {
        const v = document.querySelector('video')
        return !v.paused && v.currentTime > 0.3 && v.currentTime < 20
      },
      null,
      { timeout: 20000 },
    )
  // Date.now is the same real clock for both pages, so it can compare them.
  for (const p of [a, b])
    await p.evaluate(() => {
      const v = document.querySelector('video')
      window.log = []
      window.events = {}
      for (const name of ['seeking', 'waiting', 'pause'])
        v.addEventListener(name, () => (window.events[name] = (window.events[name] ?? 0) + 1))
      setInterval(() => window.log.push([Date.now(), v.currentTime, v.playbackRate]), 250)
    })
  // The first seconds after a start are not steady playback.
  await a.waitForTimeout(8000)
  const from = Date.now()
  await a.waitForTimeout(Number(minutes) * 60000)
  const [x, y] = await Promise.all(
    [a, b].map((p) => p.evaluate(() => ({ log: window.log, events: window.events }))),
  )
  const gaps = []
  let j = 0
  for (const [t, at] of x.log) {
    if (t < from) continue
    while (j + 1 < y.log.length && y.log[j + 1][0] <= t) j++
    const [p, q] = [y.log[j], y.log[j + 1]]
    if (!q) break
    // Position of the other player at the same moment.
    const other = p[1] + ((q[1] - p[1]) * (t - p[0])) / (q[0] - p[0])
    gaps.push({ t, ms: (at - other) * 1000 })
  }
  const sizes = gaps.map((g) => Math.abs(g.ms)).sort((m, n) => m - n)
  const pick = (f) => Math.round(sizes[Math.min(sizes.length - 1, Math.floor(sizes.length * f))])
  const adjusted = (log) => Math.round((100 * log.filter((r) => r[2] !== 1).length) / log.length)
  console.log(
    JSON.stringify(
      {
        minutes: +((gaps.at(-1).t - gaps[0].t) / 60000).toFixed(1),
        samples: gaps.length,
        under200ms: ((100 * sizes.filter((s) => s < 200).length) / sizes.length).toFixed(2) + '%',
        medianMs: pick(0.5),
        p95Ms: pick(0.95),
        p99Ms: pick(0.99),
        worstMs: pick(1),
        speedAdjustedPercent: [adjusted(x.log), adjusted(y.log)],
        events: [x.events, y.events],
        medianEachQuarterMs: [0, 1, 2, 3].map((n) => {
          const part = gaps
            .slice((gaps.length * n) / 4, (gaps.length * (n + 1)) / 4)
            .map((g) => g.ms)
            .sort((m, k) => m - k)
          return Math.round(part[part.length >> 1])
        }),
        worst: gaps
          .sort((m, n) => Math.abs(n.ms) - Math.abs(m.ms))
          .slice(0, 5)
          .map((g) => [Math.round((g.t - from) / 1000) + 's', Math.round(g.ms)]),
      },
      null,
      1,
    ),
  )
} finally {
  await browser.close()
  links.forEach((l) => l.close())
  server.kill()
}
