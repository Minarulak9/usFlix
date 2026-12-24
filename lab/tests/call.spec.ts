import { expect, test } from '@playwright/test'
import { clip, serve, state, step, type Lab } from './lab.ts'

let lab: Lab | undefined
test.afterEach(() => lab?.stop())
test('a call never starts anything by itself and leaves the movie alone', async ({ page }) => {
  lab = await serve(4320, clip('front.mp4'), '--limit=8')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    const w = window as any,
      real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    w.captures = []
    w.tracks = []
    navigator.mediaDevices.getUserMedia = async (c) => {
      w.captures.push(Object.keys(c!).join())
      const media = await real(c)
      w.tracks.push(...media.getTracks())
      return media
    }
  })
  const captures = () => page.evaluate(() => (window as any).captures)
  await page.goto(lab.link)
  await step(page, /Download/)
  await page.getByRole('button', { name: 'Start the movie' }).click()
  await expect(page.getByText('Playing while it downloads')).toBeVisible()
  await step(page, /Practice call/)
  await page.getByRole('button', { name: 'Join practice call' }).click()
  await expect(page.getByRole('button', { name: 'Turn on microphone' })).toBeVisible()
  // Permission is already granted in this browser, and still nothing is captured.
  await page.waitForTimeout(1000)
  expect(await captures()).toEqual([])

  const before = await state(page),
    from = Date.now()
  await page.getByRole('button', { name: 'Turn on microphone' }).click()
  await expect(page.getByRole('button', { name: 'Mute' })).toBeVisible()
  expect(await captures()).toEqual(['audio'])
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  const echo = page.getByLabel('Your returned picture')
  await expect.poll(() => echo.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 15000 }).toBeGreaterThan(0)
  await expect
    .poll(() => echo.evaluate((v: HTMLVideoElement) => v.getVideoPlaybackQuality().totalVideoFrames))
    .toBeGreaterThan(20)
  const after = await state(page)
  expect(after.paused).toBe(false)
  expect(Math.abs(after.at - before.at - (Date.now() - from) / 1000)).toBeLessThan(0.7)

  await page.getByRole('button', { name: 'Leave call' }).click()
  expect(await page.evaluate(() => (window as any).tracks.map((t: MediaStreamTrack) => t.readyState))).toEqual(['ended', 'ended'])
  await expect(page.getByRole('button', { name: 'Join practice call' })).toBeVisible()
  await expect.poll(async () => (await state(page)).at).toBeGreaterThan(after.at + 0.5)
  await expect.poll(() => lab!.log()).toMatch(/"packets":[1-9]/)
  expect(errors).toEqual([])
})
