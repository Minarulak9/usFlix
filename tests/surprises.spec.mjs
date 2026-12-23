import { test, expect } from '@playwright/test'

const desk = 'http://127.0.0.1:4260'
const movie = process.env.USFLIX_MOVIE
const end = (request) => request.post(desk + '/action/end', { headers: { origin: desk } })
test.beforeEach(({ request }) => end(request))
test.afterEach(({ request }) => end(request))
const press = (p, name) => p.getByRole('button', { name, exact: true }).first().click()
const shot = async (p, n) => {
  if (process.env.USFLIX_SHOTS) await p.screenshot({ path: process.env.USFLIX_SHOTS + '/' + n + '.png' })
}
async function join(browser, link, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 375, height: 760 },
    isMobile: true,
    hasTouch: true,
    ...options,
  })
  const page = await context.newPage()
  page.errors = []
  page.on('pageerror', (e) => page.errors.push(e.message))
  await page.goto(link)
  await page.getByText('Join room').click()
  await expect(page.getByText('Choose local file')).toBeEnabled()
  return page
}

test('scheduled and instant surprises appear without disturbing the movie', async ({
  browser,
  request,
}) => {
  test.skip(!movie, 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')
  const links = await (await request.get(desk + '/room')).json()
  const a = await join(browser, links.host),
    b = await join(browser, links.guest)
  await expect(b.getByRole('button', { name: 'Surprises' })).toHaveCount(0)
  for (const p of [a, b]) {
    await p.locator('input[type=file]').setInputFiles(movie)
    await p.getByText('Check picture & sound').click()
    await expect.poll(() => p.locator('video').evaluate((v) => v.currentTime)).toBeGreaterThan(0)
    await p.getByText('I’m ready').click()
  }

  // Prepare a photo and a letter before the movie starts.
  const picture = await a.screenshot()
  await press(a, 'Surprises')
  await press(a, 'Photo')
  await a
    .getByLabel(/Choose a photo/)
    .setInputFiles({ name: 'beach.png', mimeType: 'image/png', buffer: picture })
  await expect(a.getByAltText('Chosen photo')).toBeVisible()
  await expect
    .poll(() => a.getByAltText('Chosen photo').evaluate((i) => i.naturalWidth))
    .toBeGreaterThan(0)
  await a.getByRole('textbox').fill('Our first trip')
  await press(a, 'Preview')
  await expect(a.locator('.stage .giftCard')).toContainText('Our first trip')
  await shot(a, 'preview')
  await press(a, 'Back to editing')
  await press(a, 'At a movie time')
  await a.getByLabel('Seconds').fill('12')
  await shot(a, 'editor')
  await press(a, 'Schedule surprise')
  await expect(a.getByText('00:00:12')).toBeVisible()
  await press(a, 'Schedule surprise')
  await press(a, 'Letter')
  await a.getByRole('textbox').fill('Dear you,\n\nI would watch anything with you.')
  await a.getByLabel('Seconds').fill('50')
  await press(a, 'Schedule surprise')
  await expect(a.locator('.planRow')).toHaveCount(2)
  await shot(a, 'surprises')
  await press(a, 'Close surprises')

  await a.getByText('Start together').click()
  const pos = (p) => p.locator('video').evaluate((v) => v.currentTime)
  for (const p of [a, b]) await expect.poll(() => pos(p), { timeout: 9000 }).toBeGreaterThan(0.3)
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
    const [x, y] = await Promise.all([pos(a), pos(b)])
    expect(Math.abs(x - y)).toBeLessThan(0.4)
  }

  // Send hearts from the editor while watching.
  await b.setViewportSize({ width: 667, height: 375 })
  await expect(b.locator('main.wide')).toBeVisible()
  await press(a, 'Surprises')
  await press(a, 'Hearts')
  await a.getByRole('textbox').fill('You are my favorite')
  await press(a, 'Send now')
  await expect(b.locator('.giftCard')).toContainText('You are my favorite')
  await b.waitForTimeout(900)
  await shot(b, 'hearts')
  await press(b, 'Dismiss surprise')
  await expect(b.locator('.reveal')).toHaveCount(0)
  await expect(a.locator('.planRow', { hasText: 'You are my favorite' })).toContainText('Delivered')
  expect(await pos(b)).toBeLessThan(12)

  // The photo arrives by itself at its movie time.
  await expect(b.locator('.giftCard.photo')).toBeVisible({ timeout: 16000 })
  expect(await pos(b)).toBeGreaterThan(11.7)
  await expect.poll(() => b.locator('.openGift img').evaluate((i) => i.naturalWidth)).toBeGreaterThan(0)
  await shot(b, 'photo')
  await b.locator('.openGift').click()
  await expect(b.getByRole('dialog')).toContainText('Our first trip')
  await b.keyboard.press('Escape')
  await expect(b.getByRole('dialog')).toHaveCount(0)
  await expect(b.locator('main.wide')).toBeVisible()
  await undisturbed()

  // A jump over the letter skips it, and the host can still send it.
  await a
    .getByRole('slider')
    .first()
    .evaluate((el) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      set.call(el, 52)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
  const letter = a.locator('.planRow', { hasText: 'Dear you' })
  await expect(letter).toContainText('Skipped')
  await expect(b.locator('.reveal')).toHaveCount(0)

  // Quiet mode shows a small button instead.
  await b.locator('video').tap()
  await b.getByRole('button', { name: /^Open chat/ }).click()
  await expect(b.getByRole('log').locator('.keepsake')).toHaveCount(2)
  await press(b, 'Quiet mode')
  await press(b, 'Close chat')
  await letter.click()
  await press(a, 'Right away')
  await press(a, 'Send now')
  await expect(b.getByRole('button', { name: 'A gift is waiting' })).toBeVisible({ timeout: 10000 })
  await expect(b.locator('.reveal')).toHaveCount(0)
  await shot(b, 'quiet-gift')
  await press(b, 'A gift is waiting')
  await b.getByText('A letter for you').click()
  await expect(b.getByRole('dialog')).toContainText('I would watch anything with you.')
  await shot(b, 'letter')
  await press(b, 'Close')
  expect([...a.errors, ...b.errors]).toEqual([])
  await Promise.all([a.context().close(), b.context().close()])
})

test('reduced motion shows a still surprise and drafts survive the room ending', async ({
  browser,
  request,
}) => {
  const first = await (await request.get(desk + '/room')).json()
  const a = await join(browser, first.host),
    b = await join(browser, first.guest, { reducedMotion: 'reduce' })
  await press(a, 'Surprises')
  await press(a, 'Letter')
  await a.getByRole('textbox').fill('For next time')
  await press(a, 'Save for later')
  await expect(a.locator('.planRow')).toContainText('Saved')
  await press(a, 'Hearts')
  await press(a, 'Send now')
  await expect(b.locator('.shower span').first()).toHaveCSS('animation-name', 'none')
  await expect(b.locator('.reveal')).toHaveCount(0, { timeout: 9000 })
  await Promise.all([a.context().close(), b.context().close()])
  await end(request)
  const again = await join(browser, (await (await request.get(desk + '/room')).json()).host)
  await press(again, 'Surprises')
  await expect(again.locator('.planRow')).toHaveCount(1)
  await again.getByText('For next time').click()
  await press(again, 'Delete')
  await expect(again.locator('.planRow')).toHaveCount(0)
  await again.context().close()
})
