import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { joinAs, joinHost, phone as size, press, row } from './helpers.mjs'
import { serve } from './server.mjs'

// The dashboard's own words about all this are in desk.spec.mjs. Here are the phones.
const port = 4310
let s, cleanup
const start = async () => {
  cleanup = []
  s = await serve({ after: (done) => cleanup.push(done) }, port)
}
const stop = async () => {
  for (const done of cleanup.reverse()) await done()
}
test.beforeEach(start)
test.afterEach(() => stop())

test('a link for phones exists only when phones can open it', async () => {
  const room = await s.pc.room()
  // The server already has a link here, but it works only on this PC, so there is no code to scan.
  expect(room.remote).toBe('')
  expect(room.invite.link).toContain('127.0.0.1')
  expect(room.invite.qr).toBe('')
  await s.pc.post('/phone')
  expect((await s.pc.room()).phone.qr).toBe('')
})

test('phones explain how a room ended and join the next one', async ({ browser }) => {
  const context = await browser.newContext(size)
  const phone = await context.newPage()
  async function fill() {
    const { invite, pin } = await s.pc.room()
    await phone.goto(invite.link)
    await phone.getByLabel('Your name').fill('Ana')
    await phone.getByLabel('Room PIN').fill(pin)
  }
  const people = async () => (await s.pc.room()).people.map((p) => [p.name, p.online])

  // A connection problem while joining can be retried with the same link.
  await fill()
  await context.setOffline(true)
  await press(phone, 'Join room')
  await expect(phone.getByText(/Could not reach the room/)).toBeVisible()
  await context.setOffline(false)
  await press(phone, 'Join room')
  await expect(phone.getByText('Choose local file')).toBeEnabled()
  await expect.poll(people).toEqual([['Ana', true]])
  // The invitation has done its work and does not stay in the address bar.
  expect(phone.url()).toBe('http://127.0.0.1:' + (port + 1) + '/')
  const host = await joinHost(browser, s.pc)
  await expect(row(host, 'Ana')).toBeVisible()

  await s.pc.post('/action/end')
  for (const p of [phone, host]) {
    await expect(p.getByText(/Movie night has ended/)).toBeVisible()
    await expect(p.getByText('Disconnected')).toBeVisible()
  }
  await host.context().close()

  // The next invitation works in the same tab. The phone remembers the name.
  const next = await s.pc.room()
  await phone.goto(next.invite.link)
  await expect(phone.getByLabel('Your name')).toHaveValue('Ana')
  await phone.getByLabel('Room PIN').fill(next.pin)
  await press(phone, 'Join room')
  await expect(phone.getByText('Choose local file')).toBeEnabled()

  // After a restart the old place is gone, and the phone says so instead of retrying forever.
  await stop()
  await expect(phone.getByText('Reconnecting', { exact: true })).toBeVisible({ timeout: 10000 })
  // A closed address still answers, with an error page from ngrok.
  await phone.route('**/api/me', (r) =>
    r.fulfill({ status: 404, contentType: 'text/html', body: 'ERR_NGROK_3200' }),
  )
  await phone.evaluate(() => {
    const now = Date.now
    Date.now = () => now() + 30000
  })
  await expect(phone.getByText(/Still trying to reach the room/)).toBeVisible({ timeout: 12000 })
  await phone.unroute('**/api/me')
  await start()
  await expect(phone.getByText(/This room has ended/)).toBeVisible({ timeout: 12000 })
  await context.close()
})

test('leaving is a choice, and closing UsFlix ends the room for everybody', async ({ browser }) => {
  const a = await joinAs(browser, s.pc, 'Ana'),
    b = await joinAs(browser, s.pc, 'Ben')
  await a.locator('footer').getByRole('button', { name: 'Options' }).click()
  await press(a, 'Leave room')
  await press(a.getByRole('dialog', { name: 'Leave the room?' }), 'Leave room')
  await expect(a.getByText(/Open the invitation again/)).toBeVisible()
  await expect(row(b, 'Ana')).toHaveCount(0)

  const stopped = once(s.child, 'exit')
  await s.pc.post('/action/quit')
  await expect(b.getByText(/Movie night has ended/)).toBeVisible()
  expect((await stopped)[0]).toBe(0)
  expect([a.errors, b.errors]).toEqual([[], []])
  for (const p of [a, b]) await p.context().close()
})
