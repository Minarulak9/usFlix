import { test, expect } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { joinAs, press } from './helpers.mjs'
import { serve } from './server.mjs'

const cleanup = []
test.afterEach(async () => {
  for (const done of cleanup.splice(0).reverse()) await done()
})
test('a pasted link becomes a button for the friends', async ({ browser }) => {
  const s = await serve({ after: (done) => cleanup.push(done) }, 4510)
  // The preview cannot play this, but the room only needs a length.
  const movie = join(s.dir, 'After Sundown.mp4')
  writeFileSync(movie, Buffer.alloc(3e6, 7))
  await s.pc.post('/film/path', { path: movie })
  const { version } = (await s.pc.room()).film
  await s.pc.post('/film/measure', { version, duration: 5400 })

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }),
    page = await context.newPage(),
    errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(s.pc.url)
  await expect(page.locator('.sites a')).toHaveCount(6)
  for (const a of await page.locator('.sites a').all()) {
    await expect(a).toHaveAttribute('href', /^https:/)
    await expect(a).toHaveAttribute('target', '_blank')
  }
  const field = page.getByLabel('Paste your download link')
  await press(page, 'Show to friends')
  await expect(page.getByText('That is not a complete link.')).toBeVisible()
  await field.fill('https://mega.io/')
  await press(page, 'Show to friends')
  await expect(page.getByText('That is only the start page')).toBeVisible()
  await expect(field).toBeFocused()

  const sam = await joinAs(browser, s.pc, 'Sam')
  await expect(sam.getByRole('link', { name: 'Download the movie' })).toHaveCount(0)
  await field.fill('mega.nz/file/AbCd#key')
  await press(page, 'Show to friends')
  await expect(page.getByText('Friends see a download button for MEGA')).toBeVisible()
  const button = sam.getByRole('link', { name: 'Download the movie' })
  await expect(button).toHaveAttribute('href', 'https://mega.nz/file/AbCd#key')
  await expect(button).toHaveAttribute('rel', 'noreferrer')
  await expect(sam.getByText(/3 MB from MEGA/)).toBeVisible()
  if (process.env.USFLIX_SHOTS) {
    const to = (name) => ({ path: join(process.env.USFLIX_SHOTS, name + '.png'), fullPage: true })
    await page.screenshot(to('desk'))
    await sam.screenshot(to('friend'))
    await page.setViewportSize({ width: 375, height: 800 })
    await page.screenshot(to('desk-narrow'))
  }
  for (const p of [page, sam])
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true)

  await press(page, 'Change link')
  await expect(field).toHaveValue('https://mega.nz/file/AbCd#key')
  await press(page, 'Cancel')
  await press(page, 'Remove link')
  await expect(button).toHaveCount(0)
  expect([...errors, ...sam.errors]).toEqual([])
  await context.close()
  await sam.context().close()
})
