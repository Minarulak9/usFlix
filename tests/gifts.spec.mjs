import { test, expect } from '@playwright/test'
import { join, press } from './helpers.mjs'

const desk = 'http://127.0.0.1:4280'
const end = (request) => request.post(desk + '/action/end', { headers: { origin: desk } })
test.beforeEach(({ request }) => end(request))
test.afterEach(({ request }) => end(request))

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

test('an unopened gift never hides a newer one, and hidden pages can be cancelled', async ({
  browser,
  request,
}) => {
  const links = await (await request.get(desk + '/room')).json()
  const a = await join(browser, links.host),
    b = await join(browser, links.guest)
  const sendNow = async (kind, text) => {
    await press(a, kind)
    await a.getByRole('textbox').fill(text)
    await press(a, 'Send now')
  }
  const slow = { timeout: 10000 }
  const card = b.locator('.giftCard')
  await press(a, 'Surprises')
  await sendNow('Letter', 'Open me later')
  await expect(card).toContainText('A letter for you', slow)
  await sendNow('Hearts', 'Right now')
  await expect(card).toContainText('Right now', slow)
  await press(b, 'Dismiss surprise')
  await expect(card).toContainText('A letter for you')

  // A letter being read is never interrupted.
  await b.locator('.openGift').click()
  await sendNow('Letter', 'Second letter')
  await expect(a.locator('.planRow', { hasText: 'Second letter' })).toContainText('Delivered', slow)
  await expect(b.getByRole('dialog')).toContainText('Open me later')
  await press(b, 'Close')
  await b.locator('.openGift').click()
  await expect(b.getByRole('dialog')).toContainText('Second letter')
  await press(b, 'Close')

  // A hidden page declines each offer, so the host can take the surprise back.
  await b.evaluate(() =>
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }),
  )
  await sendNow('Letter', 'Changed my mind')
  const row = a.locator('.planRow', { hasText: 'Changed my mind' })
  await expect(row).toContainText('Waiting')
  // Wait until offers are being made and refused.
  await a.waitForTimeout(6500)
  await expect(row).toContainText('Waiting')
  await row.click()
  await expect(row).toContainText('Saved')
  await b.evaluate(() =>
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }),
  )
  await b.waitForTimeout(1500)
  await expect(card).toHaveCount(0)
  await Promise.all([a.context().close(), b.context().close()])
})
