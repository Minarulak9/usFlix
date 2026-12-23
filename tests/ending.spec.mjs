import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { press } from './helpers.mjs'

const desk = 'http://127.0.0.1:4310'
const env = {
  ...process.env,
  DESK_PORT: '4310',
  ROOM_PORT: '4311',
  USFLIX_DB: ':memory:',
  USFLIX_SURPRISES: 'data/test-surprises',
  USFLIX_GIFS: 'data/test-gifs',
}
let server
async function start() {
  server = spawn(process.execPath, ['dist/server/main.js'], { env, windowsHide: true })
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => Promise.reject(Error('Server stopped'))),
  ])
}
async function crash() {
  server.kill()
  await once(server, 'exit')
}
test.beforeAll(start)
test.afterAll(crash)

test('phones and dashboard explain how a room ended', async ({ browser }) => {
  const pc = await browser.newPage()
  pc.on('dialog', (d) => d.accept())
  await pc.goto(desk)
  await expect(pc.locator('#guestState')).toHaveText('Link ready')
  const link = async () => (await (await fetch(desk + '/room')).json()).guest
  const phone = await (await browser.newContext({ viewport: { width: 375, height: 760 } })).newPage()

  // A connection problem while joining can be retried with the same link.
  await phone.goto(await link())
  await phone.context().setOffline(true)
  await press(phone, 'Join room')
  await expect(phone.getByText(/Could not reach the room/)).toBeVisible()
  await phone.context().setOffline(false)
  await press(phone, 'Join room')
  await expect(phone.getByText('Choose local file')).toBeEnabled()
  await expect(pc.locator('#guestState')).toHaveText('Connected')

  await pc.getByText('End room').click()
  await expect(pc.locator('#status')).toContainText('Room ended')
  await expect(phone.getByText(/Movie night has ended/)).toBeVisible()
  await expect(phone.getByText('Disconnected')).toBeVisible()

  // The next invitation works in the same tab.
  await phone.goto(await link())
  await press(phone, 'Join room')
  await expect(phone.getByText('Choose local file')).toBeEnabled()

  // After a restart the old seat is gone, and the phone says so instead of retrying forever.
  await crash()
  await expect(phone.getByText('Reconnecting', { exact: true })).toBeVisible({ timeout: 10000 })
  await expect(pc.locator('#status')).toContainText('not running')
  await expect(pc.locator('#guest')).toBeHidden()
  // A closed tunnel still answers, with an error page from Cloudflare.
  await phone.route('**/api/me', (r) =>
    r.fulfill({ status: 530, contentType: 'text/html', body: 'Error 1033' }),
  )
  await phone.evaluate(() => {
    const now = Date.now
    Date.now = () => now() + 30000
  })
  await expect(phone.getByText(/Still trying to reach the room/)).toBeVisible({ timeout: 12000 })
  await phone.unroute('**/api/me')
  await start()
  await expect(phone.getByText(/This room has ended/)).toBeVisible({ timeout: 12000 })
  await expect(pc.locator('#guest')).toBeVisible()

  const stopped = once(server, 'exit')
  await pc.getByText('Close UsFlix').click()
  await expect(pc.locator('#status')).toContainText('UsFlix is closed')
  expect((await stopped)[0]).toBe(0)
  await start()
  await Promise.all([phone.context().close(), pc.close()])
})
