import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join as path } from 'node:path'
import { at, differentCopy, getReady, joinAs, joinPc, offer, press, row, start } from './helpers.mjs'
import { serve } from './server.mjs'

const clip = (name) => 'data/lab/fixtures/' + name
test.skip(
  !existsSync(clip('front.mp4')) || !existsSync('dist/bin/usflix-helper.exe'),
  'Needs the test movies from the lab and the helper.',
)
// Every test has its own room.
test.describe.configure({ mode: 'parallel' })
const cleanup = [],
  pages = []
let s
async function room(port, name, share = {}) {
  s = await serve({ after: (done) => cleanup.push(done) }, port)
  await s.pc.post('/film/path', { path: clip(name) })
  expect((await s.pc.post('/share', { on: true, ...share })).status).toBe(204)
}
async function join(browser, name, options) {
  const page = await joinAs(browser, s.pc, name, options)
  pages.push(page)
  return page
}
test.afterEach(async () => {
  for (const page of pages.splice(0)) {
    expect(page.errors).toEqual([])
    await page.context().close()
  }
  for (const done of cleanup.splice(0).reverse()) await done()
})
const progress = (page) => page.getByRole('progressbar', { name: 'Downloaded' })
const percent = async (page) => Number(await progress(page).getAttribute('value'))
const whole = (page) => expect(page.getByText('Downloaded and checked')).toBeVisible({ timeout: 60000 })
const copy = async () => (await s.pc.room()).share.copies[0]

for (const [i, name] of ['front.mp4', 'end.mp4', 'vbr-longgop.mp4'].entries())
  test(name + ' plays in the room before it is complete and ends identical', async ({ browser }) => {
    await room(4450 + i * 2, name, { limit: i === 2 ? 20 : 10 })
    const host = await joinPc(browser, s.pc)
    pages.push(host)
    const sam = await join(browser, 'Sam')
    await press(sam, 'Download the movie')
    await expect(row(host, 'Sam')).toContainText('Getting the movie')
    await press(sam, 'Watch while it downloads')
    await getReady(sam)
    await getReady(host)
    expect(await percent(sam)).toBeLessThan(90)
    await start(host)
    await expect.poll(() => at(sam), { timeout: 15000 }).toBeGreaterThan(1)
    // A scene that has not arrived yet.
    await s.pc.post('/command', { action: 'seek', pos: 70, rev: (await s.pc.room()).clock.rev })
    await expect.poll(() => at(sam), { timeout: 20000 }).toBeGreaterThan(70.5)
    await expect.poll(async () => Math.abs((await at(sam)) - (await at(host)))).toBeLessThan(0.4)
    await s.pc.post('/share', { limit: 100 })
    await s.pc.post('/command', { action: 'seek', pos: 5, rev: (await s.pc.room()).clock.rev })
    await whole(sam)
    await expect.poll(async () => (await copy())?.state).toBe('done')
    // Saving changes to the finished file without stopping anybody.
    const saved = sam.waitForEvent('download')
    await press(sam, 'Save a copy')
    const file = await (await saved).path()
    expect((await readFile(file)).equals(await readFile(clip(name)))).toBe(true)
    await expect
      .poll(async () => Math.abs((await at(sam)) - (await at(host))), { timeout: 9000 })
      .toBeLessThan(0.4)
    expect((await s.pc.room()).clock.playing).toBe(true)
  })

test('the whole movie opens by itself as an ordinary file', async ({ browser }) => {
  await room(4466, 'front.mp4', { limit: 20 })
  const sam = await join(browser, 'Sam')
  await press(sam, 'Download the movie')
  await expect(sam.getByText('It opens by itself once all of it is here')).toBeVisible()
  // Nothing opens early, because nobody asked for it.
  await expect(sam.getByRole('button', { name: 'Check picture & sound' })).toHaveCount(0)
  await whole(sam)
  await getReady(sam)
  // Every place is there at once, also the end.
  expect(await sam.locator('.frame > video').evaluate((v) => v.seekable.end(0))).toBeGreaterThan(70.5)
  await s.pc.post('/command', { action: 'play', rev: (await s.pc.room()).clock.rev })
  await s.pc.post('/command', { action: 'seek', pos: 70, rev: (await s.pc.room()).clock.rev })
  await expect.poll(() => at(sam), { timeout: 9000 }).toBeGreaterThan(70.5)
})

test('a browser that cannot open its own copy says how to go on', async ({ browser }) => {
  await room(4468, 'front.mp4', { limit: 100 })
  const sam = await join(browser, 'Sam')
  await sam.evaluate(() => {
    const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      ...src,
      set(url) {
        src.set.call(this, window.whole ? url : url && 'blob:nothing')
      },
    })
  })
  await press(sam, 'Download the movie')
  await expect(sam.getByText('Tap Save a copy, then Choose local file')).toBeVisible({ timeout: 60000 })
  const saved = sam.waitForEvent('download')
  await press(sam, 'Save a copy')
  const file = await (await saved).path()
  await sam.evaluate(() => (window.whole = true))
  await getReady(sam, file)
})

test('a wrong file makes way for the download', async ({ browser }) => {
  await room(4470, 'front.mp4', { limit: 20 })
  const sam = await join(browser, 'Sam')
  await offer(sam, await differentCopy(clip('front.mp4'), test.info().outputPath('different.mp4')))
  await expect(sam.getByText('This is a different file')).toBeVisible()
  await press(sam, 'Download the movie')
  await expect(sam.getByText('It opens by itself once all of it is here')).toBeVisible()
  await expect(sam.getByText('This is a different file')).toHaveCount(0)
  // A second tap would start all over again.
  await expect(sam.getByRole('button', { name: 'Download the movie' })).toHaveCount(0)
  await whole(sam)
  await getReady(sam)
})

test('a locked phone opens the finished movie when it is back', async ({ browser }) => {
  await room(4472, 'front.mp4', { limit: 100 })
  const sam = await join(browser, 'Sam')
  const lock = (hidden) =>
    sam.evaluate((is) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => is })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  await press(sam, 'Download the movie')
  await lock(true)
  await whole(sam)
  await sam.waitForTimeout(1000)
  expect(await sam.locator('.frame > video').evaluate((v) => v.src)).toBe('')
  await lock(false)
  await getReady(sam)
})

test('many quick jumps end at the last one', async ({ browser }) => {
  await room(4464, 'vbr-longgop.mp4', { limit: 50 })
  const sam = await join(browser, 'Sam')
  await press(sam, 'Download the movie')
  await press(sam, 'Watch while it downloads')
  await getReady(sam)
  const command = async (action, more) =>
    s.pc.post('/command', { action, rev: (await s.pc.room()).clock.rev, ...more })
  await command('play')
  await expect.poll(() => at(sam), { timeout: 15000 }).toBeGreaterThan(0.5)
  for (const pos of [70, 5, 44, 80, 12, 61, 33, 75, 20, 50]) await command('seek', { pos })
  await expect.poll(() => at(sam), { timeout: 25000 }).toBeGreaterThan(50.8)
  expect(await at(sam)).toBeLessThan(75)
  // It may wait a moment for data, but never stays stopped.
  await expect.poll(async () => (await s.pc.room()).clock.playing, { timeout: 15000 }).toBe(true)
})

test('a reloaded page goes on, and a whole copy needs the PC no more', async ({ browser }) => {
  await room(4456, 'front.mp4', { limit: 10 })
  const sam = await join(browser, 'Sam')
  await press(sam, 'Download the movie')
  await expect.poll(() => percent(sam), { timeout: 40000 }).toBeGreaterThan(40)
  await sam.reload()
  await s.pc.post('/share', { limit: 0 })
  await press(sam, 'Continue the download')
  await expect.poll(() => percent(sam)).toBeGreaterThan(35)
  await whole(sam)
  await sam.reload()
  await s.pc.post('/share', { on: false })
  await press(sam, 'Watch the downloaded copy')
  await getReady(sam)
  await expect.poll(async () => (await s.pc.room()).people[0].ready).toBe(true)
  await press(sam, 'Delete from this device')
  await expect(sam.getByRole('button', { name: 'Choose local file' })).toBeVisible()
  await expect(sam.getByRole('button', { name: 'Watch the downloaded copy' })).toHaveCount(0)
  expect(
    await sam.evaluate(async () => {
      const names = []
      for await (const name of (await navigator.storage.getDirectory()).keys()) names.push(name)
      return names
    }),
  ).toEqual([])
})

test('pausing, waiting for a turn and stopping', async ({ browser }) => {
  await room(4458, 'front.mp4', { limit: 5, atOnce: 1 })
  const sam = await join(browser, 'Sam'),
    ana = await join(browser, 'Ana')
  await press(sam, 'Download the movie')
  await expect.poll(() => percent(sam), { timeout: 30000 }).toBeGreaterThan(5)
  await press(ana, 'Download the movie')
  await expect(ana.getByText('You are next')).toBeVisible()
  await press(sam, 'Pause download')
  await expect(sam.getByText('Download paused')).toBeVisible()
  await expect.poll(() => percent(ana), { timeout: 30000 }).toBeGreaterThan(5)
  await press(sam, 'Go on')
  await expect(sam.getByText('You are next')).toBeVisible()
  await s.pc.post('/share', { on: false })
  for (const page of [sam, ana])
    await expect(page.getByText('The host stopped sending the movie')).toBeVisible({ timeout: 15000 })
  await expect(sam.getByRole('button', { name: 'Choose local file' })).toBeEnabled()
})

test('a movie this device cannot play is refused early', async ({ browser }) => {
  await room(4460, 'ac3.mp4', { limit: 20 })
  const sam = await join(browser, 'Sam')
  await press(sam, 'Download the movie')
  await expect(sam.getByText('This device cannot play the movie')).toBeVisible({ timeout: 20000 })
})

const ffmpeg = path(process.env.USFLIX_TOOLS ?? path(homedir(), 'usflix-tools'), 'ffmpeg/ffmpeg.exe')
// The PC's player names the length, because UsFlix does not read this kind of file itself.
async function mkvRoom(port, from, name) {
  test.skip(!existsSync(ffmpeg), 'Needs ffmpeg.')
  const file = test.info().outputPath(name)
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-i', clip(from), '-c', 'copy', file])
  s = await serve({ after: (done) => cleanup.push(done) }, port)
  await s.pc.post('/film/path', { path: file })
  const { version } = (await s.pc.room()).film
  await s.pc.post('/film/measure', { version, duration: 72 })
  expect((await s.pc.post('/share', { on: true })).status).toBe(204)
  return file
}
test('an MKV movie arrives whole, opens by itself and keeps its kind', async ({ browser }) => {
  const file = await mkvRoom(4486, 'front.mp4', 'movie.mkv')
  const sam = await join(browser, 'Sam')
  await press(sam, 'Download the movie')
  await whole(sam)
  await expect(sam.getByRole('button', { name: 'Watch while it downloads' })).toHaveCount(0)
  await getReady(sam)
  const saving = sam.waitForEvent('download')
  await press(sam, 'Save a copy')
  const saved = await saving
  expect(saved.suggestedFilename()).toMatch(/\.mkv$/)
  expect((await readFile(await saved.path())).equals(await readFile(file))).toBe(true)
})

test('an MKV movie with sound this device cannot play is refused early', async ({ browser }) => {
  await mkvRoom(4488, 'ac3.mp4', 'ac3.mkv')
  const sam = await join(browser, 'Sam')
  await press(sam, 'Download the movie')
  await expect(sam.getByText('This device cannot play the movie')).toBeVisible({ timeout: 20000 })
})

test('without a direct way it says so and offers the own copy', async ({ browser }) => {
  await room(4462, 'front.mp4')
  const sam = await join(browser, 'Sam')
  await sam.route('**/api/movie/connect', async (route) => {
    // Either side alone is enough to connect, so both must stay unknown.
    const strip = (sdp) => sdp.replace(/a=candidate:.*\r\n/g, '')
    const r = await route.fetch({
      postData: JSON.stringify({ sdp: strip(route.request().postDataJSON().sdp) }),
    })
    await route.fulfill({ response: r, json: { sdp: strip((await r.json()).sdp) } })
  })
  await press(sam, 'Download the movie')
  await expect(sam.getByText('cannot reach the host’s PC directly')).toBeVisible({ timeout: 45000 })
  await expect(sam.getByRole('button', { name: 'Download the movie' })).toBeEnabled()
  await expect(sam.getByRole('button', { name: 'Choose local file' })).toBeEnabled()
})
