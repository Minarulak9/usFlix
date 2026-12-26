// Shows how smoothly a guest's movie runs. Not part of the normal test run.
// node tests/stutter-check.mjs <movie> [plain|slow|iphone] [seconds] [delay in ms] [jitter in ms] [hiccup in ms]
//   slow    every jump takes 0.9 seconds, like on a phone with a big movie
//   iphone  every change of the speed stops the picture for 0.25 seconds, see WebKit bug 163433
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { command, getReady, joinAs, through } from './helpers.mjs'
import { slowLink } from './network.mjs'
import { serve, until } from './server.mjs'

const [movie, kind = 'plain', seconds = '25', delay = '60', jitter = '80', hiccup = '700'] =
  process.argv.slice(2)
const port = 4400 + (process.pid % 100) * 4,
  cleanup = []
const { pc } = await serve({ after: (done) => cleanup.push(done) }, port)
const link = await slowLink(port + 2, port + 1, { delay: +delay, jitter: +jitter })
const browser = await chromium.launch({ channel: process.env.USFLIX_BROWSER ?? 'chrome' })
const imitate = (kind) => {
  const real = HTMLMediaElement.prototype,
    time = Object.getOwnPropertyDescriptor(real, 'currentTime'),
    rate = Object.getOwnPropertyDescriptor(real, 'playbackRate'),
    ready = Object.getOwnPropertyDescriptor(real, 'readyState'),
    seeking = Object.getOwnPropertyDescriptor(real, 'seeking')
  window.jumps = window.rates = 0
  // Phones do this by themselves now and then, for example when a message arrives.
  window.hiccup = (ms) => freeze(document.querySelector('.frame > video'), ms, false)
  // The picture stands still without the page having paused it.
  const freeze = (v, ms, busy) => {
    clearTimeout(v.thaw)
    v.busy = busy
    rate.set.call(v, 0)
    v.thaw = setTimeout(() => {
      v.busy = false
      rate.set.call(v, v.wanted ?? 1)
      if (busy) v.dispatchEvent(new Event('seeked'))
    }, ms)
  }
  Object.defineProperty(real, 'currentTime', {
    ...time,
    set(t) {
      window.jumps++
      time.set.call(this, t)
      if (kind === 'slow') freeze(this, 900, true)
    },
  })
  Object.defineProperty(real, 'playbackRate', {
    get() {
      return this.wanted ?? 1
    },
    set(r) {
      const changed = r !== (this.wanted ?? 1)
      this.wanted = r
      if (!changed) return
      window.rates++
      if (this.busy) return
      if (kind === 'iphone' && !this.paused) freeze(this, 250, false)
      else rate.set.call(this, r)
    },
  })
  // This is how the page recognises Safari.
  if (kind === 'iphone') HTMLVideoElement.prototype.webkitSetPresentationMode = () => {}
  if (kind === 'slow') {
    Object.defineProperty(real, 'readyState', {
      get() {
        return this.busy ? 1 : ready.get.call(this)
      },
    })
    Object.defineProperty(real, 'seeking', {
      get() {
        return this.busy || seeking.get.call(this)
      },
    })
  }
}
try {
  // The PC only steers, so it has to play the movie once and not twice.
  await pc.post('/film/path', { path: resolve(movie) })
  const guest = await joinAs(browser, through(pc, port + 2), 'Ana', {
    prepare: (page) => page.addInitScript(imitate, kind),
  })
  await getReady(guest, movie)
  // The slow connection still carries the message that this device is ready.
  await until(() =>
    command(pc, 'play').then(
      () => true,
      () => false,
    ),
  )
  await guest.waitForFunction(() => document.querySelector('.frame > video').currentTime > 0.2, null, {
    timeout: 20000,
  })
  const revision = (await pc.room()).clock.rev
  await guest.evaluate(() => {
    const v = document.querySelector('.frame > video')
    window.jumps = window.rates = 0
    window.log = []
    setInterval(() => window.log.push([performance.now(), v.currentTime]), 100)
  })
  await guest.waitForTimeout(2000)
  await guest.evaluate((ms) => window.hiccup(ms), +hiccup)
  await guest.waitForTimeout(+seconds * 1000)
  const r = await guest.evaluate(() => ({ jumps: window.jumps, rates: window.rates, log: window.log }))
  // Still means that the picture did not move for a tenth of a second.
  let still = 0
  for (let i = 1; i < r.log.length; i++) if (r.log[i][1] - r.log[i - 1][1] < 0.02) still++
  const { clock } = await pc.room()
  const at = await guest.evaluate(() => document.querySelector('.frame > video').currentTime)
  console.log(
    JSON.stringify({
      kind,
      hiccup: +hiccup,
      seconds: +seconds,
      stoodStill: Math.round((100 * still) / r.log.length) + '%',
      jumps: r.jumps,
      speedChanges: r.rates,
      roomPausesAndStarts: clock.rev - revision,
      moviePlayed: +(r.log.at(-1)[1] - r.log[0][1]).toFixed(1),
      behind: +(clock.pos + (clock.playing ? (Date.now() - clock.at) / 1000 : 0) - at).toFixed(2),
    }),
  )
} finally {
  await browser.close()
  link.close()
  for (const done of cleanup.reverse()) await done()
}
