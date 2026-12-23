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
  // Never read or change the key saved for real movie nights.
  USFLIX_KEY_FILE: 'data/test.key',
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

// Everything a person could see or copy, including what is typed into boxes.
const pageText = (p) =>
  p.evaluate(() =>
    [
      document.documentElement.outerHTML,
      ...[...document.querySelectorAll('input')].map((i) => i.value),
    ].join('\n'),
  )
// Changes what the dashboard hears, so no test ever contacts ngrok or saves a key.
async function pretend(page, changes) {
  const real = await (await fetch(desk + '/room')).json()
  await page.route('**/room', (r) => r.fulfill({ json: { ...real, ...changes } }))
}

test('the dashboard offers a link to send only when phones can open it', async ({ browser }) => {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  const pc = await context.newPage()
  const real = await (await fetch(desk + '/room')).json()
  const state = { key: true, running: true, remote: '', status: 'Connecting…', qr: '' }
  await pretend(pc, state)
  await pc.goto(desk)
  await expect(pc.locator('#progress')).toHaveText('Connecting…')
  await pc.getByText('More options').click()
  // The server already has links here, but they work only on this PC.
  expect(real.guest).toContain('127.0.0.1')
  for (const id of ['guest', 'fallback', 'testGuest', 'testFallback', 'testHost', 'qr'])
    await expect(pc.locator('#' + id)).toBeHidden()
  expect(await pageText(pc)).not.toContain('127.0.0.1')

  const remote = 'https://movie-night.ngrok-free.app'
  const guest = remote + '/#' + 'b'.repeat(64)
  await pc.unroute('**/room')
  await pretend(pc, {
    ...state,
    remote,
    guest,
    host: remote + '/#' + 'a'.repeat(64),
    qr: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
    status: '',
  })
  await expect(pc.locator('#qr')).toBeVisible()
  await expect(pc.locator('#test')).toBeHidden()
  await pc.getByRole('button', { name: 'Copy partner’s link' }).click()
  await expect.poll(() => pc.evaluate(() => navigator.clipboard.readText())).toBe(guest)
  expect(await pageText(pc)).not.toContain('127.0.0.1')

  // Both phones ready is said plainly.
  const seat = { ...real.seats.host, online: true, ready: true }
  await pc.unroute('**/room')
  await pretend(pc, {
    ...state,
    remote,
    host: '',
    guest: '',
    invites: { host: 'joined', guest: 'joined' },
    seats: { host: seat, guest: seat },
  })
  await expect(pc.locator('#both')).toBeVisible()
  await expect(pc.locator('#guestState')).toHaveText('Ready')
  await expect(pc.locator('#guest')).toBeHidden()
  await context.close()
})

test('the ngrok key is asked for once and never shown', async ({ browser }) => {
  const pc = await browser.newPage()
  const secret = '2testKeyThatMustStayHidden_12345'
  const sent = []
  let reply = 400
  await pretend(pc, { key: false, running: false, remote: '' })
  await pc.route('**/key', (r) => {
    sent.push(r.request().postDataJSON())
    return r.fulfill({ status: reply })
  })
  await pc.goto(desk)
  const box = pc.getByLabel('Your ngrok key')
  await expect(box).toHaveAttribute('type', 'password')
  await expect(pc.locator('#connect')).toBeHidden()
  const save = pc.getByRole('button', { name: 'Save', exact: true })
  // An empty key would make the server forget the saved one.
  await save.click()
  await expect(pc.locator('#keyStatus')).toContainText('Paste your ngrok key')
  expect(sent).toEqual([])
  await box.fill(secret)
  await save.click()
  await expect(pc.locator('#keyStatus')).toContainText('does not look like an ngrok key')
  await expect(box).toHaveValue('')

  reply = 204
  await pc.unroute('**/room')
  await pretend(pc, { key: true, running: false, remote: '' })
  // The page may notice the new state by itself, so open the form the way a person would.
  await expect(pc.locator('#connect')).toBeVisible()
  await pc.getByText('More options').click()
  await pc.getByRole('button', { name: 'Change key' }).click()
  await box.fill(' ' + secret + ' ')
  await save.click()
  await expect(pc.locator('#connect')).toBeVisible()
  await expect(box).toBeHidden()
  await expect(box).toHaveValue('')
  expect(sent).toEqual([{ key: secret }, { key: secret }])
  expect(await pageText(pc)).not.toContain(secret)
  expect(pc.url()).not.toContain(secret)
  await pc.close()
})

test('phones and dashboard explain how a room ended', async ({ browser }) => {
  const pc = await browser.newPage()
  pc.on('dialog', (d) => d.accept())
  await pc.goto(desk)
  await pc.getByText('More options').click()
  const partner = pc.locator('#testGuestState')
  await expect(partner).toBeVisible()
  await expect(partner).toHaveText('Waiting to join')
  // Without a public address there is a test link, but nothing to send.
  await expect(pc.locator('#testGuest')).toBeVisible()
  await expect(pc.locator('#guest')).toBeHidden()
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
  await expect(partner).toHaveText('Joined')

  await pc.getByRole('button', { name: 'End room, keep UsFlix open' }).click()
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
  await expect(pc.locator('#testGuest')).toBeHidden()
  await expect(pc.locator('#guest')).toBeHidden()
  expect(await pageText(pc)).not.toContain('127.0.0.1')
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
  await expect(pc.locator('#testGuest')).toBeVisible()
  await expect(pc.locator('#guest')).toBeHidden()

  const stopped = once(server, 'exit')
  await pc.getByRole('button', { name: 'Close UsFlix' }).click()
  await expect(pc.locator('#status')).toContainText('UsFlix is closed')
  expect((await stopped)[0]).toBe(0)
  await start()
  await Promise.all([phone.context().close(), pc.close()])
})
