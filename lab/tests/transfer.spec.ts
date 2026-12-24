import { expect, test, type Page } from '@playwright/test'
import { clip, serve, state, step, type Lab } from './lab.ts'

let lab: Lab | undefined
const errors: string[] = []
const watch = (p: Page) => {
  errors.length = 0
  p.on('pageerror', (e) => errors.push(e.message))
}
test.afterEach(async () => {
  await lab?.stop()
  expect(errors).toEqual([])
})
const phone = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }
const facts = (p: Page) => p.locator('#step4 .facts')

for (const [i, name] of ['front.mp4', 'end.mp4', 'vbr-longgop.mp4'].entries())
  test(name + ' plays before it is complete, jumps both ways and ends identical', async ({ browser }) => {
    // Fast enough to play, slow enough that a jump must fetch missing parts first.
    lab = await serve(4300 + i, clip(name), '--limit=' + (i === 2 ? 32 : 12))
    const page = await browser.newPage(phone)
    watch(page)
    await page.goto(lab.link)
    await step(page, /Download/)
    await page.getByRole('button', { name: 'Start the movie' }).click()
    await expect(page.getByText('Playing while it downloads')).toBeVisible({ timeout: 20000 })
    await expect.poll(async () => (await state(page)).at).toBeGreaterThan(0.5)
    await page.getByRole('button', { name: 'Jump ahead' }).click()
    await expect(facts(page)).toContainText('Jump ahead took', { timeout: 20000 })
    const ahead = await state(page)
    expect(ahead.at).toBeGreaterThan(71)
    expect(ahead.frames).toBeGreaterThan(5)
    expect(ahead.sound).toBeGreaterThan(1000)
    await expect(page.getByText('Playing while it downloads')).toBeVisible({ timeout: 20000 })
    await page.getByRole('button', { name: 'Jump back' }).click()
    await expect(facts(page)).toContainText('Jump back took', { timeout: 20000 })
    expect(Math.abs((await state(page)).at - 9.5)).toBeLessThan(1.5)

    await expect(page.getByText('Complete and identical to the original')).toBeVisible({ timeout: 45000 })
    // Changing to the finished file neither restarts nor stops the movie.
    console.log(name, (await facts(page).innerText()).replace(/\n+/g, ' '))
    const after = await state(page)
    expect(after.at).toBeGreaterThan(9)
    await expect.poll(async () => (await state(page)).at).toBeGreaterThan(after.at + 0.5)
    expect(Math.abs(after.duration - 90)).toBeLessThan(0.2)
    await page.getByRole('button', { name: 'Yes, it plays well' }).click()
    await page.close()
  })

test('many quick jumps end at the last one', async ({ page }) => {
  lab = await serve(4310, clip('vbr-longgop.mp4'), '--limit=60')
  watch(page)
  await page.goto(lab.link)
  await step(page, /Download/)
  await page.getByRole('button', { name: 'Start the movie' }).click()
  await expect(page.getByText('Playing while it downloads')).toBeVisible({ timeout: 20000 })
  await page.locator('.stage video').evaluate(async (v: HTMLVideoElement) => {
    for (const at of [70, 5, 44, 80, 12, 61, 33, 75, 20, 50]) {
      v.currentTime = at
      await new Promise((r) => setTimeout(r, 60))
    }
  })
  await expect.poll(async () => (await state(page)).at, { timeout: 25000 }).toBeGreaterThan(50.8)
  expect((await state(page)).at).toBeLessThan(70)
})

test('an interrupted transfer continues with what it already has', async ({ page }) => {
  const from = clip('front.mp4')
  lab = await serve(4311, from, '--limit=12')
  watch(page)
  await page.goto(lab.link)
  await step(page, /Download/)
  await page.getByRole('button', { name: 'Start the movie' }).click()
  await expect(page.getByText('Playing while it downloads')).toBeVisible({ timeout: 20000 })
  const percent = async () => Number(await page.getByRole('progressbar').getAttribute('aria-valuenow'))
  await expect.poll(percent, { timeout: 20000 }).toBeGreaterThan(35)
  await lab.stop()
  await expect(page.getByText('The connection was lost')).toBeVisible({ timeout: 30000 })
  const kept = await percent()
  expect(kept).toBeGreaterThan(35)
  lab = await serve(4311, from, '--limit=40')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('Complete and identical to the original')).toBeVisible({ timeout: 30000 })
  // Only the missing part travelled the second time.
  const sent = [...lab.log().matchAll(/"sent":(\d+)/g)].map((m) => Number(m[1]))
  await expect.poll(() => [...lab!.log().matchAll(/"sent":(\d+)/g)].length).toBeGreaterThan(0)
  const last = Number([...lab.log().matchAll(/"sent":(\d+)/g)].at(-1)![1])
  expect(last).toBeLessThan(29.8e6 * (1 - kept / 100) + 9e6)
  expect(sent.length).toBeLessThan(5)
})

test('a movie this device cannot play is refused before it is downloaded', async ({ page }) => {
  lab = await serve(4312, clip('ac3.mp4'), '--limit=20')
  watch(page)
  await page.goto(lab.link)
  await step(page, /Download/)
  await page.getByRole('button', { name: 'Start the movie' }).click()
  await expect(page.getByText(/cannot play the sound \(audio\/mp4; codecs="ac-3"\)/)).toBeVisible({ timeout: 20000 })
  expect(Number(await page.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeLessThan(50)
})

test('without a direct path it says so and offers the local copy', async ({ page }) => {
  lab = await serve(4313, clip('front.mp4'))
  watch(page)
  await page.route('**/api/connect', async (route) => {
    // Either side alone is enough to connect, so both must stay unknown.
    const strip = (sdp: string) => sdp.replace(/a=candidate:.*\r\n/g, ''),
      asked = route.request().postDataJSON()
    const r = await route.fetch({ postData: JSON.stringify({ ...asked, sdp: strip(asked.sdp) }) }),
      body = await r.json()
    body.sdp = strip(body.sdp)
    await route.fulfill({ response: r, json: body })
  })
  await page.goto(lab.link)
  await step(page, /Download/)
  await page.getByRole('button', { name: 'Start the movie' }).click()
  await expect(page.getByText(/cannot reach the PC directly.*own copy/)).toBeVisible({ timeout: 40000 })
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
})

test('a local file, storage and sending the result work on a phone screen', async ({ browser }) => {
  lab = await serve(4314, clip('front.mp4'))
  const page = await browser.newPage(phone)
  watch(page)
  await page.goto(lab.link)
  expect(page.url()).not.toContain('#')
  await page.locator('input[type=file]').setInputFiles(clip('end.mp4'))
  await expect.poll(async () => (await state(page)).at).toBeGreaterThan(0.5)
  await page.getByRole('button', { name: 'Yes, both work' }).click()
  await page.getByRole('button', { name: 'Test storage' }).click()
  await expect(page.locator('#step3')).toContainText('MB per second')
  await step(page, /Send the result/)
  const send = page.getByRole('button', { name: 'Send to the PC' })
  await expect(send).toBeDisabled()
  await page.getByLabel('Device', { exact: true }).fill('Test phone')
  await page.getByLabel('Connection').selectOption('Same computer')
  await send.click()
  await expect(page.getByText('Sent to the PC')).toBeVisible()
  // Nothing may stick out sideways on a small phone, also with large text.
  for (const [width, size] of [[375, 16], [320, 16], [360, 24]] as const) {
    await page.setViewportSize({ width, height: 700 })
    await page.evaluate((s) => (document.documentElement.style.fontSize = s + 'px'), size)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  }
  await page.close()
})

test('a stranger without the link gets nothing', async ({ page, request }) => {
  lab = await serve(4315, clip('front.mp4'))
  watch(page)
  const base = lab.link.split('/#')[0]
  await page.goto(base)
  await expect(page.getByText('Open the complete link again')).toBeVisible()
  const headers = { 'x-lab-key': 'k'.repeat(48) }
  expect((await request.get(base + '/api/movie')).status()).toBe(401)
  expect((await request.get(base + '/api/movie', { headers })).status()).toBe(200)
  const post = (origin?: string) =>
    request.post(base + '/api/connect', { headers: { ...headers, ...(origin ? { origin } : {}) }, data: { kind: 'movie', sdp: 'x' } })
  expect((await post()).status()).toBe(403)
  expect((await post('https://evil.example')).status()).toBe(403)
  expect((await post(base)).status()).toBe(400)
})
