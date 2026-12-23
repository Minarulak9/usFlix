import { test, expect, webkit } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const desk = 'http://127.0.0.1:4210'
const movie = process.env.USFLIX_MOVIE
test('two browsers check, play, interrupt, reconnect and resume a local movie', async ({
  browser,
  request,
}) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  const errors = []
  const safari = process.env.USFLIX_WEBKIT ? await webkit.launch({ channel: undefined, args: [] }) : null
  const snapshots = process.env.USFLIX_SHOTS
  const shot = async (p, n) => {
    if (snapshots) await p.screenshot({ path: snapshots + '/' + n + '.png' })
  }
  const pc = await browser.newPage()
  await pc.goto(desk)
  await pc.getByText('More options').click()
  await expect(pc.locator('#testHostState')).toBeVisible()
  await expect(pc.locator('#testHostState')).toHaveText('Waiting to join')
  await pc.locator('#title').fill('After Sundown')
  await pc.locator('#download').fill('https://example.org/movie')
  await pc.getByRole('button', { name: 'Save movie' }).click()
  await expect(pc.locator('#movieStatus')).toContainText('Saved')
  await shot(pc, 'desk')
  const { host, guest } = await (await request.get(desk + '/room')).json()
  const open = async (link, w, guestSeat = false) => {
    const guestBrowser = safari && guestSeat
    const context = await (guestBrowser ? safari : browser).newContext({
      viewport: { width: w, height: 830 },
      isMobile: true,
      hasTouch: true,
      permissions: guestBrowser ? [] : ['microphone'],
    })
    const page = await context.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.postDataBuffer()?.length > 1050000)
        errors.push('Unexpected upload')
    })
    await page.goto(link)
    await shot(page, 'welcome')
    await page.getByText('Join room').click()
    await expect(page.getByText('Choose local file')).toBeEnabled()
    return page
  }
  const a = await open(host, 390),
    b = await open(guest, 375, true)
  await shot(a, 'lobby')
  await expect(b.getByRole('link', { name: /Get movie/ })).toHaveAttribute(
    'href',
    'https://example.org/movie',
  )
  const file = (p) => p.locator('input[type=file]')
  const enable = async (p) => {
    await p.getByText('Check picture & sound').click()
    await expect
      .poll(() => p.locator('video').evaluate((v) => !v.paused && v.currentTime > 0))
      .toBe(true)
    await p.getByText('I’m ready').click()
  }
  await file(a).setInputFiles(movie)
  await enable(a)
  if (safari) {
    await file(b).setInputFiles(movie)
    await expect(
      b.getByText(/Could not play this file/).or(b.getByText('Check picture & sound')),
    ).toBeVisible({ timeout: 24000 })
    if (await b.getByText(/Could not play this file/).isVisible()) {
      await expect(b.getByText('Choose local file')).toBeEnabled()
      await expect(a.getByText('Waiting for your partner')).toBeDisabled()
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
  await file(b).setInputFiles({
    name: 'different.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.concat([await readFile(movie), Buffer.alloc(12)]),
  })
  await expect(b.getByText('Choose another file')).toBeVisible()
  await file(b).setInputFiles(movie)
  await enable(b)
  await expect(a.getByText('Start together')).toBeEnabled()
  await shot(a, 'ready')
  await a.getByText('Start together').click()
  await expect(a.locator('.counter')).toBeVisible()
  const pos = async (p) => p.locator('video').evaluate((v) => v.currentTime)
  const paused = async (p) => p.locator('video').evaluate((v) => v.paused)
  await expect.poll(() => pos(b), { timeout: 9000 }).toBeGreaterThan(0.3)
  await expect.poll(() => pos(a)).toBeGreaterThan(0.3)
  const gap = Math.abs((await pos(a)) - (await pos(b)))
  console.log('Initial gap, seconds', gap)
  expect(gap).toBeLessThan(0.5)
  const control = (p, label) =>
    p.getByRole('button', { name: label, exact: true }).first().click({ timeout: 4500 })
  await control(b, 'Pause')
  await expect.poll(() => paused(a)).toBe(true)
  expect(await pos(a)).toBeLessThan(8)
  await control(a, 'Forward 10 seconds')
  await expect.poll(() => pos(b)).toBeGreaterThan(10)
  await b.setViewportSize({ width: 844, height: 390 })
  await expect(b.locator('main.wide')).toBeVisible()
  await shot(b, 'cinema')
  await control(b, 'Lock controls')
  await expect(b.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0)
  await control(b, 'Unlock controls')
  await control(b, 'Mute movie')
  expect(await b.locator('video').evaluate((v) => v.muted)).toBe(true)
  expect(await a.locator('video').evaluate((v) => v.muted)).toBe(false)
  await control(b, 'Unmute movie')
  await control(b, 'Take a break')
  await expect(a.getByText(/Taking a break/)).toBeVisible()
  await control(b, 'Exit cinema')
  await b.setViewportSize({ width: 375, height: 830 })
  await control(b, 'Play')
  await expect.poll(() => paused(a)).toBe(false)
  await expect.poll(() => paused(b)).toBe(false)
  await b.locator('video').evaluate((v) => v.pause())
  await expect.poll(() => paused(a)).toBe(true)
  await control(a, 'Play')
  await expect.poll(() => paused(b)).toBe(false)
  await b.context().setOffline(true)
  await expect.poll(() => paused(a), { timeout: 17000 }).toBe(true)
  await b.context().setOffline(false)
  await expect(a.getByText('Both ready')).toBeVisible({ timeout: 18000 })
  await expect.poll(async () => Math.abs((await pos(a)) - (await pos(b)))).toBeLessThan(0.3)
  async function note(sender, recipient) {
    await control(sender, 'Voice notes')
    await sender.getByText('Record a note').click()
    await sender.getByText(/Stop · [1-9]\d*s/).click()
    const send = sender.getByText('Send voice note')
    await expect(send.or(sender.getByRole('alert'))).toBeVisible()
    if (!(await send.isVisible())) throw Error(await sender.getByRole('alert').innerText())
    await send.click()
    await expect(sender.locator('.clips audio').first()).toBeVisible()
    await control(sender, 'Close voice notes')
    await expect(recipient.getByText('New voice note')).toBeVisible()
    await control(recipient, 'Voice notes')
    await shot(recipient, 'voice')
    const audio = recipient.locator('.clips audio').first()
    await audio.evaluate((el) => el.play())
    await expect.poll(() => audio.evaluate((el) => el.currentTime)).toBeGreaterThan(0.1)
    await control(recipient, 'Close voice notes')
  }
  if (!safari) {
    await note(a, b)
    await note(b, a)
  }
  const held = await pos(a)
  await b.reload()
  await expect(b.getByText('Choose local file')).toBeEnabled()
  await file(b).setInputFiles(movie)
  await enable(b)
  await expect(a.getByText('Both ready')).toBeVisible()
  await expect.poll(async () => Math.abs((await pos(a)) - (await pos(b)))).toBeLessThan(0.3)
  expect(Math.abs((await pos(a)) - held)).toBeLessThan(0.3)
  await control(a, 'Play')
  await expect.poll(() => paused(b)).toBe(false)
  await control(b, 'Pause')
  await expect.poll(() => paused(a)).toBe(true)
  const last = await pos(a)
  await request.post(desk + '/action/end', { headers: { origin: desk } })
  const again = await (await request.get(desk + '/room')).json()
  const x = await open(again.host, 375),
    y = await open(again.guest, 375, true)
  for (const view of [x, y]) {
    await file(view).setInputFiles(movie)
    await enable(view)
  }
  await shot(x, 'resume')
  await x.getByText(/Continue together/).click()
  await expect.poll(() => pos(y), { timeout: 8000 }).toBeGreaterThan(last + 0.1)
  await Promise.all([x.context().close(), y.context().close()])
  expect(errors).toEqual([])
  await Promise.all([a.context().close(), b.context().close(), pc.close()])
  await safari?.close()
})
