import { test, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { at, getReady, joinAs, joinPc, press, start } from './helpers.mjs'
import { serve, until } from './server.mjs'

const clip = 'data/lab/fixtures/front.mp4'
test.skip(
  !existsSync(clip) || !existsSync('dist/bin/usflix-helper.exe'),
  'Needs the test movies from the lab and the helper.',
)
// Every test has its own room.
test.describe.configure({ mode: 'parallel' })
const cleanup = [],
  pages = []
let s
// The browser grants every permission, so anything that is captured was asked for by the page.
const prepare = (page) =>
  page.addInitScript(() => {
    window.captures = []
    window.tracks = []
    window.connections = 0
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (wish) => {
      window.captures.push(Object.keys(wish).join())
      if (window.refuse) throw new DOMException('no', 'NotAllowedError')
      const media = await real(wish)
      window.tracks.push(...media.getTracks())
      return media
    }
    const Real = window.RTCPeerConnection
    window.RTCPeerConnection = class extends Real {
      constructor(...a) {
        super(...a)
        window.connections++
      }
    }
  })
const used = (page) => page.evaluate(() => [window.captures.join(), window.connections])
const live = (page) =>
  page.evaluate(() => window.tracks.filter((t) => t.readyState === 'live').map((t) => t.kind))
async function room(port) {
  s = await serve({ after: (done) => cleanup.push(done) }, port)
  await s.pc.post('/film/path', { path: clip })
}
async function guest(browser, name, options) {
  const page = await joinAs(browser, s.pc, name, { prepare, ...options })
  pages.push(page)
  return page
}
const calls = async () => (await s.pc.room()).call
async function joinCall(page, button = 'Join call') {
  await press(page, button)
  await expect(page.getByRole('button', { name: 'Unmute', exact: true })).toBeVisible({ timeout: 15000 })
}
const tile = (page, name) => page.locator('.tiles li').filter({ hasText: name })
test.afterEach(async () => {
  for (const page of pages.splice(0)) {
    expect(page.errors).toEqual([])
    await page.context().close()
  }
  for (const done of cleanup.splice(0).reverse()) await done()
})

test('three people talk and see each other, and nobody is connected without joining', async ({
  browser,
}) => {
  await room(4470)
  const sam = await guest(browser, 'Sam'),
    ana = await guest(browser, 'Ana'),
    leo = await guest(browser, 'Leo')
  await joinCall(sam, 'Call')
  await expect(sam.getByText('Nobody else is in the call yet')).toBeVisible()
  await expect(ana.getByText('Sam is in a call.')).toBeVisible()
  // Being invited opens nothing, and joining turns nothing on.
  expect(await used(ana)).toEqual(['', 0])
  expect(await used(sam)).toEqual(['', 1])
  await joinCall(ana)
  await press(leo, 'Not now')
  await expect(leo.getByText('in a call')).toHaveCount(0)
  expect(await used(leo)).toEqual(['', 0])
  expect(await used(ana)).toEqual(['', 1])

  await press(sam, 'Unmute')
  await expect(sam.getByRole('button', { name: 'Mute', exact: true })).toBeVisible()
  expect(await live(sam)).toEqual(['audio'])
  await expect(tile(ana, 'Sam')).toHaveClass(/speaking/, { timeout: 15000 })
  await expect(tile(sam, 'Ana')).not.toHaveClass(/speaking/)
  await press(sam, 'Start camera')
  const picture = tile(ana, 'Sam').locator('video')
  await expect.poll(() => picture.evaluate((v) => v.videoWidth), { timeout: 15000 }).toBeGreaterThan(0)
  await joinCall(leo)
  const late = tile(leo, 'Sam').locator('video')
  await expect.poll(() => late.evaluate((v) => v.videoWidth), { timeout: 15000 }).toBeGreaterThan(0)
  await expect
    .poll(() => late.evaluate((v) => v.getVideoPlaybackQuality().totalVideoFrames))
    .toBeGreaterThan(15)

  await press(sam, 'Stop camera')
  expect(await live(sam)).toEqual(['audio'])
  await expect(picture).toHaveCount(0)
  await press(sam, 'Leave call')
  expect(await live(sam)).toEqual([])
  await expect(tile(ana, 'Sam')).toHaveCount(0)
  expect((await calls()).length).toBe(2)
  // Coming back is a new decision, also for a page that is only reloaded.
  await ana.reload()
  await expect(ana.getByText('Leo is in a call.')).toBeVisible()
  expect(await used(ana)).toEqual(['', 0])
  await until(async () => (await calls()).length === 1)
  await s.pc.post('/settings', { call: false })
  await expect(leo.getByText('The host has turned calls off.')).toBeVisible()
  await expect(leo.getByRole('button', { name: 'Call', exact: true })).toHaveCount(0)
  expect(await calls()).toEqual([])
})

test('a call leaves the movie and voice messages alone', async ({ browser }) => {
  await room(4472)
  const host = await joinPc(browser, s.pc, { prepare }),
    sam = await guest(browser, 'Sam')
  pages.push(host)
  await getReady(sam, clip)
  await getReady(host)
  await start(host)
  await expect.poll(() => at(sam), { timeout: 15000 }).toBeGreaterThan(1)
  const { rev } = (await s.pc.room()).clock
  await joinCall(sam, 'Call')
  await joinCall(host)
  const loud = () => host.locator('.frame > video').evaluate((v) => v.volume)
  expect(await loud()).toBe(1)
  await press(sam, 'Unmute')
  // The movie makes room for the voice on this device alone.
  await expect.poll(loud, { timeout: 15000 }).toBeLessThan(0.5)
  await press(sam, 'Start camera')
  await expect(tile(host, 'Sam').locator('video')).toBeVisible()
  await press(sam, 'Mute')
  await expect.poll(loud).toBe(1)
  // A refused device changes nothing else.
  await sam.evaluate(() => (window.refuse = true))
  await press(sam, 'Unmute')
  await expect(sam.getByText('may not use the microphone')).toBeVisible()
  await sam.evaluate(() => (window.refuse = false))
  await press(sam, 'Unmute')
  await expect(sam.getByRole('button', { name: 'Mute', exact: true })).toBeVisible()
  await press(sam, 'Leave call')
  await press(host, 'Leave call')
  await expect.poll(loud).toBe(1)
  const { clock } = await s.pc.room()
  expect([clock.rev, clock.playing]).toEqual([rev, true])
  await expect
    .poll(async () => Math.abs((await at(sam)) - (await at(host))), { timeout: 9000 })
    .toBeLessThan(0.3)
})

test('the call fills the screen while the movie waits, and moves over the picture', async ({
  browser,
}) => {
  await room(4476)
  const sideways = { viewport: { width: 800, height: 375 } }
  const host = await joinPc(browser, s.pc, { prepare }),
    sam = await guest(browser, 'Sam')
  pages.push(host)
  await getReady(sam, clip)
  await getReady(host)
  await start(host)
  await expect.poll(() => at(sam), { timeout: 15000 }).toBeGreaterThan(0.5)
  await joinCall(sam, 'Call')
  await joinCall(host)
  await press(sam, 'Start camera')
  await press(host, 'Start camera')
  await expect(tile(sam, 'Host').locator('video')).toBeVisible({ timeout: 15000 })
  await sam.setViewportSize(sideways.viewport)
  const box = sam.locator('.callOver'),
    inside = async () => {
      const b = await box.boundingBox()
      return b.x >= 0 && b.y >= 0 && b.x + b.width <= 800 && b.y + b.height <= 375
    }
  const show = async () => {
    if (await sam.locator('.frame.clean').count()) await sam.locator('.frame > video').tap()
    await expect(sam.locator('.frame.clean')).toHaveCount(0)
  }
  await show()
  // Dragging moves the box, far outside it stops at the edge, and nothing below is pressed.
  const grab = await sam
    .getByRole('button', { name: 'Mute', exact: true })
    .or(sam.getByRole('button', { name: 'Unmute', exact: true }))
    .boundingBox()
  await sam.mouse.move(grab.x + 10, grab.y + 10)
  await sam.mouse.down()
  await sam.mouse.move(-300, 900, { steps: 6 })
  await sam.mouse.up()
  // The whole picture may still be sliding in after the phone was turned.
  await expect.poll(async () => (await box.boundingBox()).x).toBeLessThan(12)
  expect(await inside()).toBe(true)
  expect(await live(sam)).toEqual(['video'])

  // Hiding the own view changes nothing for the others.
  await show()
  await press(sam, 'Hide my view')
  await expect(tile(sam, 'You')).toHaveCount(0)
  expect(await live(sam)).toEqual(['video'])
  await expect(tile(host, 'Sam').locator('video')).toBeVisible()
  await press(sam, 'Show my view')
  await expect(tile(sam, 'You')).toBeVisible()

  const playing = async () => (await s.pc.room()).clock.playing
  // Guests may not pause for everyone here, so the movie goes on without them looking.
  await s.pc.post('/settings', { control: 'host' })
  await expect(sam.getByRole('button', { name: 'Pause', exact: true })).toBeDisabled()
  await show()
  await press(sam, 'Full screen call')
  await expect(sam.locator('.call.big')).toContainText('The movie goes on')
  await expect.poll(async () => (await sam.locator('.call.big').boundingBox()).width).toBe(800)
  expect(await playing()).toBe(true)
  await press(sam, 'Minimize call')
  await expect(sam.locator('.call.big')).toHaveCount(0)
  expect(await inside()).toBe(true)

  await press(host, 'Full screen call')
  await expect.poll(playing).toBe(false)
  await expect(host.locator('.call.big')).toContainText('Movie paused')
  await expect
    .poll(() =>
      tile(host, 'Sam')
        .locator('video')
        .evaluate((v) => v.videoWidth > 0 && !v.paused),
    )
    .toBe(true)
  // Whoever starts the movie again brings it back for the person in the large call.
  await s.pc.post('/command', { action: 'play', rev: (await s.pc.room()).clock.rev })
  await expect(host.locator('.call.big')).toHaveCount(0)
  await expect(host.getByRole('button', { name: 'Leave call' })).toBeVisible()
})

test('somebody who is removed or loses the room leaves the call at once', async ({ browser }) => {
  await room(4474)
  const sam = await guest(browser, 'Sam'),
    ana = await guest(browser, 'Ana')
  await joinCall(sam, 'Call')
  await joinCall(ana)
  await press(sam, 'Start camera')
  await expect(sam.getByRole('button', { name: 'Stop camera' })).toBeVisible()
  const { id } = (await s.pc.room()).people.find((p) => p.name === 'Sam')
  await s.pc.post('/people/' + id + '/remove')
  await expect(sam.getByRole('button', { name: 'Leave call' })).toHaveCount(0)
  await expect.poll(() => live(sam)).toEqual([])
  await expect(tile(ana, 'Sam')).toHaveCount(0)
  await s.pc.post('/action/end')
  await expect(ana.getByRole('button', { name: 'Leave call' })).toHaveCount(0)
})
