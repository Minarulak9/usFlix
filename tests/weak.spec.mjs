import { test, expect } from '@playwright/test'
import {
  at,
  desk,
  differentCopy,
  fresh,
  gap,
  getReady,
  joinAs,
  joinHost,
  offer,
  paused,
  press,
  row,
  start,
  through,
} from './helpers.mjs'
import { slowLink } from './network.mjs'
import { serve } from './server.mjs'

const pc = desk(4350)
const movie = process.env.USFLIX_MOVIE
const shots = process.env.USFLIX_SHOTS
const cleanup = []
let home, away
test.beforeAll(async () => {
  await serve({ after: (done) => cleanup.push(done) }, 4350)
  home = await slowLink(4352, 4351, { delay: 15, jitter: 20 })
  away = await slowLink(4353, 4351, { delay: 200, jitter: 150 })
})
test.afterAll(async () => {
  home?.close()
  away?.close()
  for (const done of cleanup.reverse()) await done()
})
test.beforeEach(async () => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  await fresh(pc)
})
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
  const a = await joinHost(browser, through(pc, 4352)),
    b = await joinAs(browser, through(pc, 4353), 'Ana')
  await getReady(a, movie)
  await getReady(b, movie)
  await start(a)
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

  // A lost connection comes back by itself. A quick return does not stop anybody.
  const { rev } = (await pc.room()).clock
  home.drop()
  await expect(a.getByText('Reconnecting', { exact: true }).first()).toBeVisible()
  await expect(a.getByText('2 watching')).toBeVisible()
  await b.waitForTimeout(3300)
  expect((await pc.room()).clock.rev).toBe(rev)
  expect([await paused(a), await paused(b)]).toEqual([false, false])
  away.drop()
  await expect(b.getByText('Reconnecting', { exact: true }).first()).toBeVisible()
  await expect(b.getByText(/^2 (watching|here)$/)).toBeVisible({ timeout: 15000 })
  await expect.poll(() => gap(a, b), { timeout: 8000 }).toBeLessThan(0.3)
  expect([a.errors, b.errors]).toEqual([[], []])
  await Promise.all([a.context().close(), b.context().close()])
})
test('the sound check warns when this phone cannot play the sound or picture', async ({ browser }) => {
  const p = await joinHost(browser, pc)
  const check = async (property) => {
    // Reports what Chrome reports for a file whose track it cannot decode.
    if (property)
      await p.evaluate((name) => {
        Object.defineProperty(document.querySelector('video'), name, {
          configurable: true,
          get: () => 0,
        })
      }, property)
    await offer(p, movie)
    await press(p, 'Check picture & sound')
    await expect(p.getByText('Can you see and hear the movie?')).toBeVisible()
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
  const { invite, pin } = await pc.room()
  const next = (p) => p.locator('.content button.main')

  // The part after # can get lost on the way to the app.
  const lost = await browser.newPage()
  await lost.route('**/api/me', (r) => r.abort())
  await lost.goto('http://127.0.0.1:4351/')
  await expect(lost.getByText(/Could not reach the room/)).toBeVisible()
  await lost.unroute('**/api/me')
  await press(lost, 'Try again')
  await expect(lost.getByText(/Open the invitation again/)).toBeVisible()
  await expect(next(lost)).toHaveCount(0)
  const enter = async (link, code) => {
    await lost.goto(link)
    await lost.getByLabel('Your name').fill('Lena')
    await lost.getByLabel('Room PIN').fill(code)
    await press(lost, 'Join room')
  }
  await enter('http://127.0.0.1:4351/#' + '0'.repeat(64), pin)
  await expect(lost.getByRole('alert')).toHaveText(
    'This invitation no longer works. Ask the host for the newest link.',
  )
  await enter(invite.link, pin === '0000' ? '1111' : '0000')
  await expect(lost.getByRole('alert')).toHaveText('That PIN is not right. Check it with the host.')
  // Only the PIN has to be typed again.
  await expect(lost.getByLabel('Your name')).toHaveValue('Lena')
  await expect(lost.getByLabel('Room PIN')).toHaveValue('')
  expect((await pc.room()).people).toEqual([])
  await lost.close()

  const a = await joinHost(browser, pc),
    b = await joinAs(browser, pc, 'Ana')
  await getReady(a, movie)
  await expect(next(a)).toHaveText('Waiting for Ana')
  await expect(next(a)).toBeDisabled()
  await expect(row(a, 'Ana')).toContainText('Choosing a file')
  await offer(b, await differentCopy(movie, test.info().outputPath('different.mp4')))
  await expect(next(b)).toHaveText('Choose another file')
  await expect(
    b.getByText('This is a different file. Ask the host for the same movie file.'),
  ).toBeVisible()
  await expect(b.getByText('Change file')).toHaveCount(0)
  for (const p of [a, b]) await expect(row(p, 'Ana')).toContainText('Different file')
  // Only the phone with the wrong file has something to do.
  await expect(row(a, 'Host')).toContainText('Ready')
  await expect(next(a)).toHaveText('Waiting for Ana')
  await offer(b, { name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(90000) })
  await expect(b.getByText(/Could not play this file/)).toBeVisible()
  await expect(next(b)).toHaveText('Choose local file')
  await getReady(b, movie)
  await expect(b.getByText('You are all set. The host starts the movie.')).toBeVisible()
  await expect(next(b)).toHaveCount(0)
  await start(a)
  await expect(next(b)).toHaveText('Cinema view')

  // Afterwards nothing on the page pretends the room still works.
  await pc.post('/action/end')
  for (const p of [a, b]) {
    await expect(p.getByText(/Movie night has ended/)).toBeVisible()
    await expect(p.locator('.content button')).toHaveCount(0)
  }
  expect([a.errors, b.errors]).toEqual([[], []])
  await Promise.all([a.context().close(), b.context().close()])
})
test('a movie that is too heavy for a phone is named as the reason', async ({ browser }) => {
  const a = await joinHost(browser, pc),
    b = await joinAs(browser, pc, 'Ana')
  await getReady(a, movie)
  await getReady(b, movie)
  await b.evaluate(() => {
    const from = performance.now()
    // Half of all pictures come too late.
    HTMLVideoElement.prototype.getVideoPlaybackQuality = () => {
      const total = Math.round((performance.now() - from) / 40)
      return { totalVideoFrames: total, droppedVideoFrames: Math.round(total / 2) }
    }
  })
  await start(a)
  await expect(b.getByText('This movie is too heavy for this device')).toBeVisible({ timeout: 50000 })
  const { people, struggling } = await pc.room()
  expect(struggling).toEqual([people.find((p) => p.name === 'Ana').id])
  await expect(a.getByText('too heavy')).toHaveCount(0)
  await Promise.all([a.context().close(), b.context().close()])
})
test('large text keeps every key action reachable', async ({ browser }) => {
  const size = { viewport: { width: 360, height: 640 } }
  const a = await joinHost(browser, pc, size),
    b = await joinAs(browser, pc, 'Ana', size)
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
  await getReady(a, movie)
  await getReady(b, movie)
  await inspect(a, 'ready')
  await start(a)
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
