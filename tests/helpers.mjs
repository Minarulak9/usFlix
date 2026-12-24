import { expect } from '@playwright/test'
import { appendFile, copyFile, writeFile } from 'node:fs/promises'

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
// The private side of a server, as the dashboard uses it.
export function desk(port) {
  const url = 'http://127.0.0.1:' + port
  return {
    url,
    room: async () => (await fetch(url + '/room')).json(),
    async post(path, body) {
      const r = await fetch(url + path, {
        method: 'POST',
        headers: { Origin: url, 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      })
      return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) }
    },
  }
}
export const computer = { viewport: { width: 900, height: 620 }, isMobile: false, hasTouch: false }
export const phone = { viewport: { width: 375, height: 760 }, isMobile: true, hasTouch: true }
// A room without people, messages or saved places. The database outlives each room.
export async function fresh(pc) {
  await pc.post('/action/end')
  await pc.post('/places/clear')
}
// The same room, reached through another port, for example a slow connection.
export const through = (pc, port) => ({
  ...pc,
  async room() {
    const room = await pc.room()
    for (const way of [room.invite, room.phone])
      if (way) way.link = way.link.replace(/:\d+(?=\/#)/, ':' + port)
    return room
  },
})
// Presses a button on the dashboard, always with the newest revision.
export async function command(pc, action, more) {
  const { rev } = (await pc.room()).clock
  const { body } = await pc.post('/command', { action, rev, ...more })
  if (!body.ok) throw Error('The dashboard could not ' + action + ': ' + body.error)
}
// Options are for the browser, except prepare, which runs before the page opens.
async function visit(browser, link, { prepare, ...options } = {}) {
  const context = await browser.newContext({ ...phone, ...options })
  const page = await context.newPage()
  page.errors = []
  page.on('pageerror', (e) => page.errors.push(e.message))
  await prepare?.(page)
  await page.goto(link)
  return page
}
export async function joinAs(browser, pc, name, options) {
  const { invite, pin } = await pc.room()
  const page = await visit(browser, invite.link, options)
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Room PIN').fill(pin)
  await press(page, 'Join room')
  await expect(page.getByRole('button', { name: 'Choose local file' })).toBeEnabled()
  return page
}
export async function joinHost(browser, pc, options) {
  await pc.post('/phone')
  const page = await visit(browser, (await pc.room()).phone.link, options)
  await expect(page.getByRole('button', { name: 'Choose local file' })).toBeEnabled()
  return page
}
// The host's own view on the PC, which plays the movie picked on the dashboard.
export async function joinPc(browser, pc, options) {
  const { body } = await pc.post('/pc')
  const page = await visit(browser, body.link, { ...computer, ...options })
  await expect(row(page, 'Host')).toBeVisible()
  return page
}
// One person in the list of people.
export const row = (page, name) => page.locator('.seats .person').filter({ hasText: name })
export const start = (page) => page.getByRole('button', { name: /^(Start|Continue) together/ }).click()
// The same movie with other bytes. A path, because sending the bytes themselves is slow.
export async function differentCopy(movie, file) {
  await copyFile(movie, file)
  await appendFile(file, Buffer.alloc(12))
  return file
}
// Hands over a file without expecting that it fits.
export const offer = (page, file) => page.locator('.room > input[type=file]').setInputFiles(file)
export async function gap(a, b) {
  const [x, y] = await Promise.all([at(a), at(b)])
  return Math.abs(x - y)
}
export async function choose(page, file) {
  await offer(page, file)
  await expect(page.getByRole('button', { name: 'Check picture & sound' })).toBeEnabled({
    timeout: 25000,
  })
}
export async function getReady(page, file) {
  if (file) await choose(page, file)
  await press(page, 'Check picture & sound')
  await expect
    .poll(() => page.locator('.frame > video').evaluate((v) => !v.paused && v.currentTime > 0))
    .toBe(true)
  await press(page, 'I’m ready')
}
export const at = (page) => page.locator('.frame > video').evaluate((v) => v.currentTime)
export const paused = (page) => page.locator('.frame > video').evaluate((v) => v.paused)
export const pickFile = (file, movie) => writeFile(file, movie)
