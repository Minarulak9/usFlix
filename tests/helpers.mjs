import { expect } from '@playwright/test'

export const press = (p, name) => p.getByRole('button', { name, exact: true }).first().click()
// Presses like a thumb: down, wait, optionally slide sideways, up.
export async function hold(p, button, ms, slide = 0) {
  const b = await button.boundingBox()
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await p.mouse.down()
  await p.waitForTimeout(ms)
  if (slide) await p.mouse.move(b.x + b.width / 2 - slide, b.y + b.height / 2, { steps: 4 })
  await p.mouse.up()
}
export async function join(browser, link, options = {}) {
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
