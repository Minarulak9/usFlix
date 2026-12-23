import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join, press } from './helpers.mjs'
import { slowLink } from './network.mjs'

const desk = 'http://127.0.0.1:4350'
const movie = process.env.USFLIX_MOVIE
const shots = process.env.USFLIX_SHOTS
let server, home, away
test.beforeAll(async () => {
  server = spawn(process.execPath, ['dist/server/main.js'], {
    env: {
      ...process.env,
      DESK_PORT: '4350',
      ROOM_PORT: '4351',
      USFLIX_DB: ':memory:',
      USFLIX_SURPRISES: 'data/test-surprises',
      USFLIX_GIFS: 'data/test-gifs',
    },
    windowsHide: true,
  })
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => Promise.reject(Error('Server stopped'))),
  ])
  home = await slowLink(4352, 4351, { delay: 15, jitter: 20 })
  away = await slowLink(4353, 4351, { delay: 200, jitter: 150 })
})
test.afterAll(async () => {
  home?.close()
  away?.close()
  server.kill()
})
const at = (p) => p.locator('video').evaluate((v) => v.currentTime)
const paused = (p) => p.locator('video').evaluate((v) => v.paused)
const gap = async (a, b) => Math.abs((await at(a)) - (await at(b)))
async function enable(p) {
  await p.locator('input[type=file]').setInputFiles(movie)
  await press(p, 'Check picture & sound')
  await expect.poll(() => p.locator('video').evaluate((v) => v.currentTime > 0)).toBe(true)
  await press(p, 'I’m ready')
}
// An earlier test in the same room may have left a saved position.
const begin = (p) => p.getByRole('button', { name: /^(Start|Continue) together/ }).click()
// Taps without waiting for anything in between, as impatient thumbs do.
const tap = (p, ...labels) =>
  p.evaluate(async (names) => {
    for (const name of names) {
      const pick = name === 'Play or pause' ? '.play' : '[aria-label="' + name + '"]'
      document.querySelector('.controls ' + pick)?.click()
      await new Promise((r) => setTimeout(r, 90))
    }
  }, labels)

test('a slow phone keeps every skip and both settle after rapid commands', async ({ browser }) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  await fetch(desk + '/action/end', { method: 'POST', headers: { origin: desk } })
  const room = await (await fetch(desk + '/room')).json()
  const a = await join(browser, room.host.replace(':4351', ':4352')),
    b = await join(browser, room.guest.replace(':4351', ':4353'))
  await enable(a)
  await enable(b)
  await begin(a)
  await expect.poll(() => at(b), { timeout: 9000 }).toBeGreaterThan(0.3)
  await expect.poll(() => gap(a, b)).toBeLessThan(0.3)
  await press(a, 'Pause')
  await expect.poll(() => paused(b)).toBe(true)
  const from = await at(a)

  await tap(b, 'Forward 10 seconds', 'Forward 10 seconds', 'Forward 10 seconds')
  await expect.poll(() => at(a), { timeout: 5000 }).toBeCloseTo(from + 30, 0)
  await expect.poll(() => gap(a, b)).toBeLessThan(0.1)
  await tap(b, 'Back 10 seconds', 'Back 10 seconds', 'Back 10 seconds')
  await expect.poll(() => at(a), { timeout: 5000 }).toBeCloseTo(from, 0)

  // Both people press everything at once. Whoever wins, the phones must agree.
  const keys = ['Play or pause', 'Forward 10 seconds', 'Play or pause', 'Back 10 seconds']
  await Promise.all([tap(a, ...keys, ...keys, ...keys), tap(b, ...keys, ...keys, ...keys)])
  await a.waitForTimeout(2500)
  if (await paused(a)) await press(a, 'Play')
  await expect.poll(() => paused(b)).toBe(false)
  await expect.poll(() => paused(a)).toBe(false)
  await expect.poll(() => gap(a, b), { timeout: 5000 }).toBeLessThan(0.2)

  // A two second gap in the connection must not stop the movie.
  await press(a, 'Pause')
  await expect.poll(() => paused(b)).toBe(true)
  await tap(a, ...Array(5).fill('Back 10 seconds'))
  await expect.poll(() => at(b), { timeout: 5000 }).toBeLessThan(0.1)
  await press(a, 'Play')
  await expect.poll(() => paused(b)).toBe(false)
  const before = await at(b)
  away.stall(2000)
  await b.waitForTimeout(2200)
  expect([await paused(a), await paused(b)]).toEqual([false, false])
  expect((await at(b)) - before).toBeGreaterThan(1.7)

  // A lost connection comes back by itself.
  away.drop()
  await expect(b.getByText('Playing together').or(b.getByText('Both ready'))).toBeVisible({
    timeout: 15000,
  })
  await expect.poll(() => gap(a, b), { timeout: 8000 }).toBeLessThan(0.3)
  expect([a.errors, b.errors]).toEqual([[], []])
  await Promise.all([a.context().close(), b.context().close()])
})
test('the sound check warns when this phone cannot play the sound or picture', async ({ browser }) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  await fetch(desk + '/action/end', { method: 'POST', headers: { origin: desk } })
  const p = await join(browser, (await (await fetch(desk + '/room')).json()).host)
  const check = async (property) => {
    // Reports what Chrome reports for a file whose track it cannot decode.
    if (property)
      await p.evaluate((name) => {
        Object.defineProperty(document.querySelector('video'), name, {
          configurable: true,
          get: () => 0,
        })
      }, property)
    await p.locator('input[type=file]').setInputFiles(movie)
    await press(p, 'Check picture & sound')
    await expect(p.getByText('Can you see and hear the preview?')).toBeVisible()
  }
  await check('webkitAudioDecodedByteCount')
  await expect(p.getByText(/No sound is playing/)).toBeVisible()
  await expect(p.locator('.content button.main')).toHaveText('Choose another file')
  await p.evaluate(() => delete document.querySelector('video').webkitAudioDecodedByteCount)
  await check('videoHeight')
  await expect(p.getByText(/No picture is showing/)).toBeVisible()
  await p.evaluate(() => delete document.querySelector('video').videoHeight)
  await check()
  await p.waitForTimeout(3000)
  await expect(p.getByText(/No (sound|picture) is/)).toHaveCount(0)
  await expect(p.getByText('Choose another file')).toHaveCount(0)
  await p.context().close()
})
test('every step shows one clear next action', async ({ browser }) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  await fetch(desk + '/action/end', { method: 'POST', headers: { origin: desk } })
  const room = await (await fetch(desk + '/room')).json()
  const next = (p) => p.locator('.content button.main')

  // The part after # can get lost on the way to the app.
  const lost = await browser.newPage()
  await lost.route('**/api/me', (r) => r.abort())
  await lost.goto('http://127.0.0.1:4351/')
  await expect(lost.getByText(/Could not reach the room/)).toBeVisible()
  await lost.unroute('**/api/me')
  await press(lost, 'Try again')
  await expect(lost.getByText(/Tap the link from your partner’s message again/)).toBeVisible()
  await expect(next(lost)).toHaveCount(0)
  await lost.goto('http://127.0.0.1:4351/#' + '0'.repeat(64))
  await press(lost, 'Join room')
  await expect(lost.getByText(/This link is used or expired/)).toBeVisible()
  await expect(next(lost)).toHaveCount(0)
  await lost.close()

  const a = await join(browser, room.host),
    b = await join(browser, room.guest)
  await enable(a)
  await expect(next(a)).toBeDisabled()
  await expect(a.getByText(/Your partner is choosing the movie file/)).toBeVisible()
  await b.locator('input[type=file]').setInputFiles({
    name: 'different.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.concat([await readFile(movie), Buffer.alloc(12)]),
  })
  for (const p of [a, b]) {
    await expect(next(p)).toHaveText('Choose another file')
    await expect(p.getByText('Not the same file')).toHaveCount(2)
    await expect(p.getByText('Change file')).toHaveCount(0)
  }
  await b.locator('input[type=file]').setInputFiles({
    name: 'broken.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.alloc(90000),
  })
  await expect(b.getByText(/Could not play this file/)).toBeVisible()
  await expect(next(b)).toHaveText('Choose local file')
  await enable(b)
  await expect(next(b)).toHaveText('Waiting for your partner to start')
  await begin(a)
  await expect(next(b)).toHaveText('Cinema view')

  // Afterwards nothing on the page pretends the room still works.
  await fetch(desk + '/action/end', { method: 'POST', headers: { origin: desk } })
  await expect(a.getByText(/Movie night has ended.*scan the new QR code on the PC/)).toBeVisible()
  await expect(b.getByText(/Movie night has ended.*ask your partner for a new link/)).toBeVisible()
  for (const p of [a, b]) await expect(p.locator('.content button')).toHaveCount(0)
  expect([a.errors, b.errors]).toEqual([[], []])
  await Promise.all([a.context().close(), b.context().close()])
})
test('large text keeps every key action reachable', async ({ browser }) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  await fetch(desk + '/action/end', { method: 'POST', headers: { origin: desk } })
  const room = await (await fetch(desk + '/room')).json()
  const size = { viewport: { width: 360, height: 640 } }
  const a = await join(browser, room.host, size),
    b = await join(browser, room.guest, size)
  // Enlarges text the way a phone's text size setting does.
  const enlarge = () => {
    const visit = (rules) => {
      for (const r of rules) {
        if (r.style?.fontSize.endsWith('px'))
          r.style.fontSize = parseFloat(r.style.fontSize) * 1.5 + 'px'
        if (r.cssRules) visit(r.cssRules)
      }
    }
    for (const s of document.styleSheets) visit(s.cssRules)
  }
  for (const p of [a, b]) await p.evaluate(enlarge)
  const problems = []
  async function inspect(p, name, fits = false) {
    await p.waitForTimeout(400)
    if (shots) await p.screenshot({ path: shots + '/large-' + name + '.png' })
    const found = await p.evaluate((mustFit) => {
      const out = [],
        w = innerWidth,
        h = innerHeight
      if (document.documentElement.scrollWidth > w + 1) out.push('page scrolls sideways')
      const dialog = document.querySelector('dialog[open]')
      for (const el of (dialog ?? document).querySelectorAll('button, a, input[type=range], textarea')) {
        const r = el.getBoundingClientRect()
        const label = (el.ariaLabel || el.innerText || el.tagName).trim().slice(0, 30)
        if (!r.width || !el.checkVisibility({ opacityProperty: true })) continue
        if (r.left < -1 || r.right > w + 1) out.push(label + ' leaves the side')
        if (mustFit && (r.top < -1 || r.bottom > h + 1)) out.push(label + ' leaves the screen')
        if (mustFit) {
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          if (top && !el.contains(top) && !top.contains(el) && !el.disabled)
            out.push(label + ' is covered')
        }
        if (el.scrollWidth > el.clientWidth + 2 && el.tagName === 'BUTTON')
          out.push(label + ' is cut off')
      }
      return out
    }, fits)
    problems.push(...found.map((f) => name + ': ' + f))
  }
  await inspect(a, 'lobby')
  await enable(a)
  await enable(b)
  await inspect(a, 'ready')
  await begin(a)
  await expect.poll(() => at(b), { timeout: 9000 }).toBeGreaterThan(0.3)
  await press(a, 'Pause')
  await expect.poll(() => paused(b)).toBe(true)
  await inspect(a, 'watching')
  await a.setViewportSize({ width: 640, height: 360 })
  await expect(a.locator('main.wide')).toBeVisible()
  await inspect(a, 'cinema', true)
  await press(a, 'Open chat')
  await inspect(a, 'cinema-chat', true)
  await a.keyboard.press('Escape')
  await a.setViewportSize({ width: 360, height: 640 })
  await press(b, 'Chat')
  await inspect(b, 'chat')
  expect(problems).toEqual([])
  await Promise.all([a.context().close(), b.context().close()])
})
