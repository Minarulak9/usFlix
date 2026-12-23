import { test, expect } from '@playwright/test'
import { hold, join, press } from './helpers.mjs'

const desk = 'http://127.0.0.1:4200'
const movie = process.env.USFLIX_MOVIE
const video = (p) => p.locator('video').evaluate((v) => ({ at: v.currentTime, paused: v.paused }))
const paused = (p) => video(p).then((v) => v.paused)
const at = (p) => video(p).then((v) => v.at)
const end = () => fetch(desk + '/action/end', { method: 'POST', headers: { origin: desk } })
let a, b
test.beforeEach(async ({ browser }) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  await end()
  const links = await (await fetch(desk + '/room')).json()
  ;[a, b] = await Promise.all([join(browser, links.host), join(browser, links.guest)])
  for (const p of [a, b]) {
    await p.locator('input[type=file]').setInputFiles(movie)
    await press(p, 'Check picture & sound')
    await press(p, 'I’m ready')
  }
  await a.getByRole('button', { name: /^(Start|Continue) together/ }).click()
  await expect.poll(() => at(b), { timeout: 9000 }).toBeGreaterThan(0.3)
})
test.afterEach(async () => {
  if (!a) return
  expect([a.errors, b.errors]).toEqual([[], []])
  await Promise.all([a.context().close(), b.context().close()])
  await end()
})
async function drag(p, from, to) {
  const touch = await p.context().newCDPSession(p)
  const bar = await p.locator('.track').boundingBox()
  const send = (type, part) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        part === undefined
          ? []
          : [
              bar.height > bar.width
                ? { x: bar.x + 2, y: bar.y + bar.height * part }
                : { x: bar.x + bar.width * part, y: bar.y + 2 },
            ],
    })
  await send('touchStart', from)
  for (let i = 1; i <= 8; i++) await send('touchMove', from + ((to - from) * i) / 8)
  await send('touchEnd')
}
// How far the clock, the pink line and the handle are from the movie, in seconds.
const mismatch = (p) =>
  p.evaluate(() => {
    const v = document.querySelector('video'),
      [m, s] = document.querySelector('.progress span').textContent.split(':'),
      box = (q) => document.querySelector(q).getBoundingClientRect(),
      track = box('.track'),
      knob = box('.knob'),
      fill = box('.fill'),
      down = track.height > track.width,
      share = (n) =>
        (down ? (n - track.top) / track.height : (n - track.left) / track.width) * v.duration
    return Math.max(
      ...[
        +m * 60 + +s + 0.5,
        share(down ? knob.top + knob.height / 2 : knob.left + knob.width / 2),
        share(down ? fill.bottom : fill.right),
      ].map((n) => Math.abs(n - v.currentTime)),
    )
  })

test('the bar and clock keep following the movie after a finger moves them', async () => {
  for (const [from, to] of [
    [0.1, 0.6],
    [0.6, 0.2],
  ]) {
    await drag(a, from, to)
    await expect.poll(() => at(b)).toBeGreaterThan(to * 60 - 1.5)
    await a.waitForTimeout(1600)
    for (const p of [a, b]) expect(await mismatch(p)).toBeLessThan(1.2)
  }
  expect(Math.abs((await at(a)) - (await at(b)))).toBeLessThan(0.4)
})
test('one tap opens cinema view sideways, and turning the phone opens and closes it', async () => {
  await press(a, 'Cinema view')
  const picture = () => a.locator('video').boundingBox()
  // The browser may turn the screen itself. Otherwise the page is turned.
  await expect(a.locator('main.wide')).toBeVisible()
  await expect.poll(async () => (await picture()).height).toBeGreaterThan(700)
  expect((await picture()).width).toBeLessThanOrEqual(376)
  for (const name of ['Pause', 'Hold to talk', 'Open chat', 'Exit cinema'])
    await expect(a.locator('.controls').getByRole('button', { name, exact: true })).toBeInViewport({
      ratio: 1,
    })
  await drag(a, 0.05, 0.5)
  await expect.poll(() => at(b)).toBeGreaterThan(28)
  await a.waitForTimeout(1500)
  expect(await mismatch(a)).toBeLessThan(1.2)
  // Typing sideways is impossible, so the chat stands upright.
  await a.locator('.toggleChat').click()
  await expect(a.locator('main.turned')).toHaveCount(0)
  await expect(a.getByRole('textbox', { name: 'Message' })).toBeInViewport({ ratio: 1 })
  await press(a, 'Close chat')
  if (await a.locator('.frame.clean').count()) await a.locator('video').tap()
  await press(a, 'Exit cinema')
  await expect(a.locator('main.wide')).toHaveCount(0)

  await b.setViewportSize({ width: 760, height: 375 })
  await expect(b.locator('main.wide')).toBeVisible()
  await b.setViewportSize({ width: 375, height: 760 })
  await expect(b.locator('main.wide')).toHaveCount(0)
})
test('hold to talk sends, and listening pauses the movie for both', async () => {
  await a.locator('footer').getByText('Chat', { exact: true }).click()
  const mic = a.locator('.composer .mic'),
    sent = a.locator('.thread .voiceNote'),
    pop = b.locator('.voicePop')
  await hold(a, mic, 1400)
  await expect(sent).toHaveCount(1)
  await expect(pop).toBeVisible()
  await pop.locator('.voiceNote').click()
  for (const p of [a, b]) await expect.poll(() => paused(p)).toBe(true)
  await expect(a.getByText('Paused for a voice message.').first()).toBeVisible()
  for (const p of [a, b]) await expect.poll(() => paused(p), { timeout: 8000 }).toBe(false)
  await expect(pop).toHaveCount(0)

  // Sliding away or only tapping sends nothing. Right after sending, the button works again.
  await hold(a, mic, 1000, 130)
  await expect(a.locator('.talk')).toHaveCount(0)
  await hold(a, mic, 40)
  await expect(a.locator('.talk')).toContainText('Hold to talk')
  await expect(sent).toHaveCount(1)
  await hold(a, mic, 1000)
  await expect(sent).toHaveCount(2)
  await hold(a, mic, 1000)
  await expect(sent).toHaveCount(3)

  // If somebody presses Play or Pause meanwhile, that choice stays.
  await pop.locator('.voiceNote').click()
  await expect.poll(() => paused(a)).toBe(true)
  await expect(a.getByText('Both ready')).toBeVisible()
  await a.locator('.controls .play').click()
  await expect.poll(() => paused(b)).toBe(false)
  await a.locator('.controls .play').click()
  await expect.poll(() => paused(b)).toBe(true)
  await b.waitForTimeout(3000)
  expect(await paused(a)).toBe(true)

  // A message that cannot be sent waits for another try.
  await a.route('**/api/notes', (r) => r.abort())
  await hold(a, mic, 1000)
  await expect(a.locator('.talk')).toContainText('Not sent')
  await a.unroute('**/api/notes')
  await press(a, 'Retry')
  await expect(sent).toHaveCount(4)
})
test('a photo travels from the chat to full size and back without touching the movie', async () => {
  await b.evaluate(() => {
    window.interruptions = []
    for (const name of ['pause', 'seeking', 'emptied'])
      document.querySelector('video').addEventListener(name, () => window.interruptions.push(name))
  })
  await a.locator('footer').getByText('Chat', { exact: true }).click()
  await a.getByLabel('Send a photo').setInputFiles('design/UsFlix-Player.png')
  await expect(a.getByAltText('Photo to send')).toBeVisible()
  await a.getByRole('textbox', { name: 'Message' }).fill('Look at us')
  await press(a, 'Send photo')
  await expect(a.locator('.message .photo img')).toBeVisible()
  await expect(a.locator('.picked')).toHaveCount(0)

  // It arrives over the partner's movie and opens from there.
  const pop = b.locator('.toast .popPhoto'),
    viewer = b.locator('dialog.viewer'),
    big = viewer.locator('img')
  await expect(pop).toContainText('Look at us')
  await expect(pop.locator('img')).toBeVisible()
  const start = await pop.locator('img').boundingBox()
  await b.evaluate(() => {
    window.widths = []
    const watch = () => {
      const image = document.querySelector('dialog.viewer img')
      if (image) window.widths.push(image.getBoundingClientRect().width)
      if (window.widths.length < 200) requestAnimationFrame(watch)
    }
    watch()
  })
  await pop.click()
  await expect(viewer).toHaveClass(/bars/)
  await expect.poll(async () => Math.round((await big.boundingBox()).width)).toBe(375)
  const widths = await b.evaluate(() => window.widths)
  // Begins at the size of the small picture, then only ever grows.
  expect(widths[0]).toBeLessThan(start.width * 2.5)
  for (let i = 1; i < widths.length; i++) expect(widths[i]).toBeGreaterThanOrEqual(widths[i - 1] - 0.5)
  await expect(viewer.getByRole('link', { name: 'Save photo' })).toBeVisible()
  await press(viewer, 'Close')
  await expect(viewer).toHaveCount(0)

  // Later it is still in the chat, next to the texts and voice messages.
  await b.locator('footer').getByText('Chat', { exact: true }).click()
  const message = b.locator('.message', { hasText: 'Look at us' })
  await message.locator('.photo').click()
  await expect(viewer).toHaveClass(/bars/)
  const box = await big.boundingBox()
  await b.mouse.move(180, box.y + box.height / 2)
  await b.mouse.down()
  await b.mouse.move(180, box.y + box.height / 2 + 160, { steps: 6 })
  await b.mouse.up()
  await expect(viewer).toHaveCount(0)
  await expect(message.locator('.photo img')).toBeVisible()
  expect(await b.evaluate(() => window.interruptions)).toEqual([])
})
