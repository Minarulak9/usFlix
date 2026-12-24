import { test, expect } from '@playwright/test'
import { desk, fresh, joinAs, joinHost, press } from './helpers.mjs'

const pc = desk(4280)
test.beforeEach(() => fresh(pc))
test.afterEach(() => fresh(pc))

test('reduced motion shows a still surprise and drafts survive the room ending', async ({ browser }) => {
  const a = await joinHost(browser, pc),
    b = await joinAs(browser, pc, 'Ana', { reducedMotion: 'reduce' })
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
  await pc.post('/action/end')
  const again = await joinHost(browser, pc)
  await press(again, 'Surprises')
  await expect(again.locator('.planRow')).toHaveCount(1)
  await again.getByText('For next time').click()
  await press(again, 'Delete')
  await expect(again.locator('.planRow')).toHaveCount(0)
  await again.context().close()
})

test('an unopened gift never hides a newer one, and hidden pages can be cancelled', async ({
  browser,
}) => {
  const a = await joinHost(browser, pc),
    b = await joinAs(browser, pc, 'Ana')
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
