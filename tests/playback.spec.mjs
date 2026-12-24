import { test, expect, webkit } from '@playwright/test'
import {
  at,
  desk,
  differentCopy,
  fresh,
  gap,
  getReady,
  hold,
  joinAs,
  joinHost,
  offer,
  paused,
  press,
  row,
  start,
} from './helpers.mjs'

const pc = desk(4210)
const movie = process.env.USFLIX_MOVIE
test.beforeEach(() => fresh(pc))
test.afterEach(() => fresh(pc))

test('two browsers check, play, interrupt, reconnect and resume a local movie', async ({ browser }) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  test.setTimeout(150000)
  const errors = []
  const safari = process.env.USFLIX_WEBKIT ? await webkit.launch({ channel: undefined, args: [] }) : null
  const snapshots = process.env.USFLIX_SHOTS
  const shot = async (p, n) => {
    if (snapshots) await p.screenshot({ path: snapshots + '/' + n + '.png' })
  }
  const options = (width, microphone = true) => ({
    viewport: { width, height: 830 },
    permissions: microphone ? ['microphone'] : [],
    prepare: (page) => {
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('request', (req) => {
        if (req.method() === 'POST' && req.postDataBuffer()?.length > 1050000)
          errors.push('Unexpected upload')
      })
    },
  })
  const a = await joinHost(browser, pc, options(390)),
    b = await joinAs(safari ?? browser, pc, 'Ana', options(375, !safari))
  await shot(a, 'lobby')
  await getReady(a, movie)
  await pc.post('/film/title', { title: 'After Sundown' })
  for (const p of [a, b]) await expect(p.getByRole('heading', { name: 'After Sundown' })).toBeVisible()
  if (safari) {
    await offer(b, movie)
    await expect(
      b.getByText(/Could not play this file/).or(b.getByText('Check picture & sound')),
    ).toBeVisible({ timeout: 24000 })
    if (await b.getByText(/Could not play this file/).isVisible()) {
      await expect(b.getByText('Choose local file')).toBeEnabled()
      await expect(a.getByRole('button', { name: 'Waiting for Ana' })).toBeDisabled()
      await b.setViewportSize({ width: 844, height: 390 })
      await expect(b.getByText('Choose local file')).toBeVisible()
      await shot(b, 'webkit-unavailable')
      await safari.close()
      test.skip(
        true,
        'Desktop WebKit rejected local media. Verified the guest error path only. Test Safari on iPhone.',
      )
    }
  }
  await offer(b, await differentCopy(movie, test.info().outputPath('different.mp4')))
  await expect(b.getByText('Choose another file')).toBeVisible()
  await getReady(b, movie)
  await expect(a.getByText('Start together')).toBeEnabled()
  await shot(a, 'ready')
  await start(a)
  await expect(a.locator('.counter')).toBeVisible()
  await expect.poll(() => at(b), { timeout: 9000 }).toBeGreaterThan(0.3)
  await expect.poll(() => at(a)).toBeGreaterThan(0.3)
  const first = await gap(a, b)
  console.log('Initial gap, seconds', first)
  expect(first).toBeLessThan(0.5)
  await press(b, 'Pause')
  await expect.poll(() => paused(a)).toBe(true)
  expect(await at(a)).toBeLessThan(8)
  await press(a, 'Forward 10 seconds')
  await expect.poll(() => at(b)).toBeGreaterThan(10)
  await b.setViewportSize({ width: 844, height: 390 })
  await expect(b.locator('main.wide')).toBeVisible()
  await shot(b, 'cinema')
  await press(b, 'Lock controls')
  await expect(b.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0)
  await press(b, 'Unlock controls')
  await press(b, 'Mute movie')
  expect(await b.locator('video').evaluate((v) => v.muted)).toBe(true)
  expect(await a.locator('video').evaluate((v) => v.muted)).toBe(false)
  await press(b, 'Unmute movie')
  await press(b, 'Take a break')
  await expect(a.getByText(/Taking a break/)).toBeVisible()
  await press(b, 'Exit cinema')
  await b.setViewportSize({ width: 375, height: 830 })
  await press(b, 'Play')
  await expect.poll(() => paused(a)).toBe(false)
  await expect.poll(() => paused(b)).toBe(false)

  // Losing the connection stops the movie, and it is ready to go on afterwards.
  await b.context().setOffline(true)
  await expect.poll(() => paused(a), { timeout: 17000 }).toBe(true)
  await expect(a.getByText(/Ana is away/)).toBeVisible()
  await b.context().setOffline(false)
  await expect(row(a, 'Ana')).toContainText('Ready', { timeout: 18000 })
  await expect(a.getByText('2 here')).toBeVisible()
  await expect.poll(() => gap(a, b)).toBeLessThan(0.3)
  async function note(sender, recipient, name) {
    await hold(sender, sender.locator('footer .mic'), 1600)
    const pop = recipient.locator('.voicePop')
    await expect(pop).toBeVisible()
    await shot(recipient, 'voice')
    await pop.locator('.voiceNote').click()
    await expect(pop.getByRole('button', { name: 'Pause ' + name + '’s voice message' })).toBeVisible()
    await expect(pop.locator('.heard').first()).toBeVisible()
    await expect(pop).toHaveCount(0, { timeout: 9000 })
  }
  if (!safari) {
    await note(a, b, 'Host')
    await note(b, a, 'Ana')
  }
  const held = await at(a)
  await b.reload()
  await expect(b.getByText('Choose local file')).toBeEnabled()
  await expect(row(a, 'Ana')).toContainText('Choosing the file again')
  await getReady(b, movie)
  await expect(row(a, 'Ana')).toContainText('Ready')
  await expect.poll(() => gap(a, b)).toBeLessThan(0.3)
  expect(Math.abs((await at(a)) - held)).toBeLessThan(0.3)
  await press(a, 'Play')
  await expect.poll(() => paused(b)).toBe(false)
  await press(b, 'Pause')
  await expect.poll(() => paused(a)).toBe(true)
  const last = await at(a)
  await pc.post('/action/end')
  const x = await joinHost(browser, pc, options(375)),
    y = await joinAs(browser, pc, 'Ana', options(375))
  for (const view of [x, y]) await getReady(view, movie)
  await shot(x, 'resume')
  await x.getByText(/Continue together/).click()
  await expect.poll(() => at(y), { timeout: 8000 }).toBeGreaterThan(last + 0.1)
  expect(errors).toEqual([])
  for (const p of [x, y, a, b]) await p.context().close()
  await safari?.close()
})

test('a device that stops by itself can come back, and two people wait for each other', async ({
  browser,
}) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  const a = await joinHost(browser, pc),
    b = await joinAs(browser, pc, 'Ana')
  for (const p of [a, b]) await getReady(p, movie)
  await start(a)
  await expect.poll(() => at(b), { timeout: 9000 }).toBeGreaterThan(0.3)
  const stop = () => b.locator('video').evaluate((v) => v.pause())
  const { rev } = (await pc.room()).clock

  // A short stop is that device's own business.
  await a.evaluate(() => {
    window.pauses = 0
    document.querySelector('video').addEventListener('pause', () => window.pauses++)
  })
  await stop()
  await expect(row(a, 'Ana')).toContainText('Away')
  await press(b, 'Rejoin the movie')
  await expect.poll(() => paused(b)).toBe(false)
  await expect.poll(() => gap(a, b)).toBeLessThan(0.3)
  await a.waitForTimeout(3300)
  expect(await a.evaluate(() => window.pauses)).toBe(0)
  expect((await pc.room()).clock.rev).toBe(rev)

  // A longer one stops the movie, because only one viewer is left.
  await stop()
  await a.waitForTimeout(1500)
  expect(await paused(a)).toBe(false)
  await expect.poll(() => paused(a)).toBe(true)
  await expect(a.getByText(/Ana is away/)).toBeVisible()
  // The phone that stopped can still return without anybody's help.
  await press(b, 'Rejoin the movie')
  await expect(a.getByText('Ana is back. Press play to go on.')).toBeVisible()
  await press(b, 'Play')
  for (const p of [a, b]) await expect.poll(() => paused(p)).toBe(false)
  await expect.poll(() => gap(a, b)).toBeLessThan(0.3)

  // A phone in the background stops only itself, and rejoins when it is opened again.
  const background = (hidden) =>
    b.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  await background(true)
  await expect.poll(() => paused(b)).toBe(true)
  await expect(row(a, 'Ana')).toContainText('Away')
  expect(await paused(a)).toBe(false)
  await background(false)
  await expect.poll(() => paused(b)).toBe(false)
  await expect.poll(() => gap(a, b)).toBeLessThan(0.3)
  expect(await paused(a)).toBe(false)
  expect([a.errors, b.errors]).toEqual([[], []])
  for (const p of [a, b]) await p.context().close()
})
