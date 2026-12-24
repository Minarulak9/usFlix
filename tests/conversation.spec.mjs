import { test, expect } from '@playwright/test'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { at, desk, fresh, gap, getReady, hold, joinAs, joinHost, press, start } from './helpers.mjs'

const pc = desk(4240)
const movie = process.env.USFLIX_MOVIE
const folder = 'data/test-gifs'
test.beforeAll(async () => {
  await mkdir(folder, { recursive: true })
  // Every file needs different bytes, because identical GIFs share one ID.
  const tiny = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
  for (let i = 0; i < 20; i++) {
    const bytes = Buffer.from(tiny)
    bytes[13] = 20 + i * 11
    await writeFile(folder + '/generated-' + String(i).padStart(2, '0') + '.gif', bytes)
  }
})
// Each test starts from an empty room, even when the one before it stopped early.
test.beforeEach(() => fresh(pc))
test.afterAll(async () => {
  for (const f of await readdir(folder))
    if (f.startsWith('generated-')) await rm(folder + '/' + f, { force: true })
})

test('two phones chat and react while the movie keeps playing', async ({ browser }) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  const shot = async (p, n) => {
    if (process.env.USFLIX_SHOTS)
      await p.screenshot({ path: process.env.USFLIX_SHOTS + '/' + n + '.png' })
  }
  const portrait = { width: 375, height: 760 },
    landscape = { width: 667, height: 375 }
  // Nobody here allows the microphone.
  const prepare = (page) =>
    page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('Permission denied', 'NotAllowedError'))
    })
  const field = (p) => p.getByRole('textbox', { name: 'Message' })
  const thread = (p) => p.getByRole('log')
  async function say(p, text) {
    await field(p).fill(text)
    await field(p).press('Enter')
  }
  expect((await pc.room()).gifs.ready).toBeGreaterThan(0)
  const a = await joinHost(browser, pc, { prepare }),
    b = await joinAs(browser, pc, 'Ana', { prepare })

  // Chat works before anyone has chosen a movie.
  await a.getByRole('button', { name: 'Chat', exact: true }).click()
  await say(a, 'I saved you a seat')
  await expect(b.getByText('New message')).toBeVisible()
  await expect(b.locator('.toast p')).toHaveText('I saved you a seat')
  await press(a, 'Close chat')
  for (const p of [a, b]) await getReady(p, movie)
  await start(a)
  await expect.poll(() => at(b), { timeout: 9000 }).toBeGreaterThan(0.3)
  await expect.poll(() => at(a)).toBeGreaterThan(0.3)
  // From here on, any pause, seek or remount of either player fails the test.
  for (const p of [a, b])
    await p.locator('video').evaluate((v) => {
      window.original = v
      window.interruptions = []
      for (const name of ['pause', 'seeking', 'emptied'])
        v.addEventListener(name, () => window.interruptions.push(name + ' at ' + v.currentTime))
    })
  const undisturbed = async () => {
    for (const p of [a, b]) {
      expect(await p.evaluate(() => window.interruptions)).toEqual([])
      expect(await p.evaluate(() => document.querySelector('video') === window.original)).toBe(true)
    }
    expect(await gap(a, b)).toBeLessThan(0.4)
  }

  await press(b, 'Open chat, new message')
  await expect(thread(b)).toContainText('I saved you a seat')
  await say(b, 'Right next to you 🤍')
  await expect(thread(b)).toContainText('Right next to you')
  await expect(a.locator('.toast')).toContainText('Right next to you')
  await shot(a, 'toast')

  // Portrait keyboard, then rotation. The unsent draft has to survive both.
  await field(b).fill('half a thought')
  await b.setViewportSize({ width: 375, height: 340 })
  await expect(b.locator('main.wide')).toHaveCount(0)
  await expect(field(b)).toBeInViewport({ ratio: 1 })
  await shot(b, 'keyboard')
  await b.setViewportSize(landscape)
  await expect(b.locator('main.wide.chatting')).toBeVisible()
  await expect(field(b)).toHaveValue('half a thought')
  await expect(field(b)).toBeInViewport({ ratio: 1 })
  await shot(b, 'chat-landscape')
  await b.setViewportSize(portrait)
  await field(b).fill('')
  await undisturbed()

  // Phones mostly send with the button. The field keeps focus so the keyboard stays open.
  await field(b).fill('sent with a tap')
  await b.getByRole('button', { name: 'Send message' }).tap()
  await expect(thread(a)).toHaveCount(0)
  await expect(thread(b).getByText('sent with a tap')).toHaveCount(1)
  await expect(field(b)).toBeFocused()
  await expect(field(b)).toHaveValue('')

  // GIFs
  await press(b, 'Emoji and GIFs')
  await press(b, 'Send heart')
  await expect(a.locator('.float')).toHaveCount(1)
  await press(b, 'GIFs')
  await shot(b, 'tray')
  await press(b, 'Send GIF 1')
  await expect(a.locator('.floatGif img')).toBeVisible()
  await expect
    .poll(() =>
      thread(b)
        .locator('img.gif')
        .evaluate((i) => i.naturalWidth),
    )
    .toBeGreaterThan(0)
  await shot(b, 'chat')
  await expect(a.locator('.floatGif')).toHaveCount(0, { timeout: 6000 })

  // Denied microphone leaves everything else usable.
  await b.locator('.composer .mic').click()
  await expect(b.locator('.talk')).toContainText('Microphone unavailable')
  await expect(field(b)).toBeEnabled()

  // Double-tap low on the picture, where the timeline would appear after the first tap.
  await a.setViewportSize(landscape)
  await expect(a.locator('main.wide')).toBeVisible()
  await expect(a.locator('.frame.clean')).toBeVisible({ timeout: 8000 })
  const heartsBefore = await b.evaluate(() => {
    window.hearts = 0
    new MutationObserver((all) => {
      for (const m of all) for (const n of m.addedNodes) if (n.matches?.('.float')) window.hearts++
    }).observe(document.querySelector('.floats'), { childList: true })
    return window.hearts
  })
  expect(heartsBefore).toBe(0)
  await a.touchscreen.tap(400, 300)
  await a.touchscreen.tap(402, 302)
  await expect.poll(() => b.evaluate(() => window.hearts)).toBe(1)
  await a.waitForTimeout(400)
  await expect(a.locator('.frame.clean')).toBeVisible()
  await a.touchscreen.tap(400, 200)
  await expect(a.locator('.frame.clean')).toHaveCount(0)
  await press(a, 'Reactions')
  for (let i = 0; i < 12; i++) await press(a, 'Send laugh')
  expect(await a.locator('.float').count()).toBeLessThanOrEqual(8)
  await shot(a, 'reactions')
  for (const name of [
    'Open chat, new message',
    'Reactions',
    'Hold to talk',
    'Lock controls',
    'Exit cinema',
  ]) {
    const box = await a.getByRole('button', { name, exact: true }).first().boundingBox()
    expect(box.width).toBeGreaterThanOrEqual(43.9)
    expect(box.x + box.width).toBeLessThanOrEqual(667)
  }
  await undisturbed()

  // Quiet mode hides overlays on this phone and still collects messages.
  await press(b, 'Quiet mode')
  await press(b, 'Close chat')
  await press(a, 'Send laugh')
  await press(a, 'Open chat, new message')
  await say(a, 'psst')
  const unread = b.getByRole('button', { name: 'Open chat, new message' })
  await expect(unread).toHaveCount(1)
  await expect(b.locator('.toast, .float')).toHaveCount(0)
  // The guest is still in cinema view, where a tap brings back the controls.
  if (await b.locator('.frame.clean').count()) await b.locator('video').tap()
  await unread.click()
  await expect(thread(b)).toContainText('psst')
  await press(b, 'Quiet mode')
  await undisturbed()

  // A message written offline is delivered once, in order, after reconnecting.
  await a.context().setOffline(true)
  await expect(a.locator('.chatTop .live')).toHaveCount(0, { timeout: 15000 })
  await say(a, 'sent from a tunnel')
  await expect(a.getByText('Waiting for connection')).toBeVisible()
  await a.context().setOffline(false)
  await expect(thread(b)).toContainText('sent from a tunnel', { timeout: 15000 })
  await expect(a.getByText('Waiting for connection')).toHaveCount(0)
  for (const p of [a, b]) await expect(p.getByText('sent from a tunnel')).toHaveCount(1)
  expect([a.errors, b.errors]).toEqual([[], []])

  await pc.post('/action/end')
  await expect(thread(b)).not.toContainText('I saved you a seat')
  await Promise.all([a.context().close(), b.context().close()])
})

test('holding an emoji sends many, from the bottom to the top', async ({ browser }) => {
  const a = await joinHost(browser, pc),
    b = await joinAs(browser, pc, 'Ana')
  await b.evaluate(() => {
    window.groups = 0
    new MutationObserver((all) => {
      for (const m of all) for (const n of m.addedNodes) if (n.matches?.('.float')) window.groups++
    }).observe(document.querySelector('.floats'), { childList: true })
  })
  const groups = () => b.evaluate(() => window.groups)
  await a.getByRole('button', { name: 'Chat', exact: true }).click()
  await press(a, 'Emoji and GIFs')
  await hold(a, a.getByRole('button', { name: 'Send fire' }), 1700)
  await expect.poll(groups).toBeGreaterThanOrEqual(3)
  await a.waitForTimeout(800)
  const sent = await groups()
  expect(sent).toBeLessThanOrEqual(4)
  await press(a, 'Send popcorn')
  await expect.poll(groups).toBe(sent + 1)
  await expect(b.locator('.float').last().locator('b')).toHaveCount(6)
  await expect(b.locator('.float')).toHaveCount(0, { timeout: 6000 })
  await Promise.all([a.context().close(), b.context().close()])
})

test('reduced motion shows still reactions that clear themselves', async ({ browser }) => {
  const page = await joinHost(browser, pc, { reducedMotion: 'reduce', isMobile: false, hasTouch: false })
  await page.getByRole('button', { name: 'Chat', exact: true }).click()
  await page.getByRole('button', { name: 'Emoji and GIFs' }).click()
  await page.getByRole('button', { name: 'Send heart' }).click()
  await expect(page.locator('.float')).toHaveCSS('animation-name', 'none')
  await page.getByRole('button', { name: 'GIFs', exact: true }).click()
  await page.getByRole('button', { name: 'Send GIF 1' }).click()
  await expect(page.getByRole('log').locator('canvas.gif')).toBeVisible()
  await expect(page.locator('.float, .floatGif')).toHaveCount(0, { timeout: 7000 })
  await page.context().close()
})

test('a large GIF folder loads one page at a time', async ({ browser }) => {
  const wanted = new Set()
  const page = await joinHost(browser, pc, {
    isMobile: false,
    hasTouch: false,
    prepare: (p) =>
      p.on('request', (r) => {
        const id = r.url().match(/\/api\/gifs\/([0-9a-f]{64})$/)?.[1]
        if (id) wanted.add(id)
      }),
  })
  await page.getByRole('button', { name: 'Chat', exact: true }).click()
  await page.getByRole('button', { name: 'Emoji and GIFs' }).click()
  await page.getByRole('button', { name: 'GIFs', exact: true }).click()
  const tiles = page.locator('.gifs canvas')
  await expect(tiles).toHaveCount(6)
  // Only still copies stay on the page once each picture has arrived.
  await expect(page.locator('.tray img')).toHaveCount(0)
  // Long enough for the favorites to preload as well.
  await page.waitForTimeout(2500)
  expect(wanted.size).toBe(6)
  await page.getByText('Show more').click()
  await expect(tiles).toHaveCount(12)
  await expect(page.locator('.tray img')).toHaveCount(0)
  expect(wanted.size).toBe(12)
  await page.context().close()
})
