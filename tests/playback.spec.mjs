import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const desk = 'http://127.0.0.1:4210'
const movie = process.env.USFLIX_MOVIE
test('two independent phones watch a local movie and exchange voice notes', async ({
  browser,
  request,
}) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  const errors = []
  const snapshots = process.env.USFLIX_SHOTS
  const shot = async (p, n) => {
    if (snapshots) await p.screenshot({ path: snapshots + '/' + n + '.png' })
  }
  const pc = await browser.newPage()
  await pc.goto(desk)
  await expect(pc.locator('#hostState')).toHaveText('Available')
  await shot(pc, 'desk')
  const { host, guest } = await (await request.get(desk + '/room')).json()
  const open = async (link, w) => {
    const context = await browser.newContext({
      viewport: { width: w, height: 830 },
      isMobile: true,
      hasTouch: true,
      permissions: ['microphone'],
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
    b = await open(guest, 375)
  await shot(a, 'lobby')
  const file = (p) => p.locator('input[type=file]')
  const enable = (p) => p.getByText('Enable playback').click()
  await file(a).setInputFiles(movie)
  await enable(a)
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
  await control(b, 'Expand cinema')
  await shot(b, 'cinema')
  await control(b, 'Exit cinema')
  await b.setViewportSize({ width: 375, height: 830 })
  await control(b, 'Play')
  await expect.poll(() => paused(a)).toBe(false)
  await b.context().setOffline(true)
  await expect.poll(() => paused(a), { timeout: 17000 }).toBe(true)
  await b.context().setOffline(false)
  await expect(a.getByText('Both ready')).toBeVisible({ timeout: 18000 })
  await expect.poll(async () => Math.abs((await pos(a)) - (await pos(b)))).toBeLessThan(0.3)
  async function note(sender, recipient) {
    await control(sender, 'Voice notes')
    await sender.getByText('Record a note').click()
    await sender.getByText(/Stop · 1s/).click()
    await sender.getByText('Send voice note').click()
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
  await note(a, b)
  await note(b, a)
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
  expect(errors).toEqual([])
  await Promise.all([a.context().close(), b.context().close(), pc.close()])
})
