import { expect } from '@playwright/test'

export const press = (p, name) => p.getByRole('button', { name, exact: true }).first().click()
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
