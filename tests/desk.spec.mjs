import { test, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { press } from './helpers.mjs'
import { serve, until } from './server.mjs'

const movie = resolve(process.env.USFLIX_MOVIE || 'data/lab/fixtures/minute.mp4')
test.skip(!existsSync(movie), 'Set USFLIX_MOVIE to a 40+ second H.264 MP4 with audio.')

// Its own server, with a stand-in for ngrok and a file that answers for the Windows file window.
const port = 4420,
  chosen = join(tmpdir(), 'usflix-desk-pick.txt'),
  cleanup = []
let s, page, context
const errors = []
test.beforeEach(async ({ browser }) => {
  await writeFile(chosen, movie)
  s = await serve({ after: (done) => cleanup.push(done) }, port, {
    USFLIX_PICK: chosen,
    USFLIX_NGROK: 'tests/fake-ngrok.mjs',
    USFLIX_CHECK: 'http://127.0.0.1:' + (port + 1),
    FAKE_NGROK_LOG: join(tmpdir(), 'usflix-desk-ngrok.log'),
    USFLIX_OPEN: '0',
  })
  context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  // Nothing in this test may leave the PC.
  await context.route(/^https:/, (route) => route.fulfill({ body: 'Another room' }))
  page = await context.newPage()
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(s.pc.url)
})
test.afterEach(async () => {
  expect(errors).toEqual([])
  await context.close()
  for (const done of cleanup.splice(0).reverse()) await done()
})
const dialog = () => page.getByRole('dialog')
const confirm = (name) => dialog().getByRole('button', { name, exact: true }).click()
async function saveKey() {
  await page.getByLabel('Your ngrok key').fill('desk-test-key-1234567890')
  await press(page, 'Save key')
}
const step = (name) => expect(page.locator('.steps [aria-current=step]')).toHaveText(new RegExp(name))
async function openRoom() {
  if (!(await s.pc.room()).key) await saveKey()
  await press(page, 'Open the room')
  await expect(page.getByAltText('QR code of the room link')).toBeVisible()
}
async function viewer(name) {
  const { cookie } = await s.guest(name)
  const socket = await s.connect(cookie)
  const { bytes, sample, duration } = (await s.pc.room()).film
  return {
    ready() {
      socket.emit('file', { bytes, sample, duration })
      socket.emit('ready', true)
    },
    other: () => socket.emit('file', { bytes: 5, sample: 'a'.repeat(64), duration }),
  }
}

test('a new PC sets up ngrok first, then one step leads to the next', async () => {
  await step('Connect ngrok')
  await expect(page.getByRole('heading', { level: 1, name: 'First, connect ngrok' })).toBeVisible()
  for (const name of ['Choose a movie', 'Watch on this PC', 'Open the room'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  // Only one button stands out, and it moves on with the host.
  const main = page.locator('main .main:not(:disabled)')
  await expect(main).toHaveText('Open ngrok')
  const [ngrok] = await Promise.all([context.waitForEvent('page'), main.click()])
  expect(ngrok.url()).toContain('https://dashboard.ngrok.com/')
  await ngrok.close()
  await expect(main).toHaveText('Save key')
  // Whoever does not want to do it now can come back to it.
  await press(page, 'Do this later')
  await expect(page.getByRole('button', { name: 'Choose a movie', exact: true })).toBeVisible()
  await press(page, 'Step 1: Connect ngrok')
  await saveKey()
  await step('Choose a movie')
  await expect(main).toHaveText('Choose a movie')
  await main.click()
  await step('Open the room')
  await expect(main).toHaveText('Open the room')
  await main.click()
  await step('Invite friends')
  await expect(main.filter({ hasText: 'Copy invitation' })).toBeVisible()
  const sam = await viewer('Sam')
  await step('Start')
  await expect(page.getByText('Wait until somebody is ready. Getting ready: Sam.')).toBeVisible()
  sam.ready()
  await expect(page.getByText('Everybody is ready.')).toBeVisible()
  await press(page, 'Start the movie')
  await expect(page.locator('.steps')).toHaveCount(0)
})
test('the host chooses, invites, starts, controls and resumes', async () => {
  await saveKey()
  await press(page, 'Choose a movie')
  await expect(page.getByText('H.264 video')).toBeVisible()
  await expect.poll(() => page.locator('video').evaluate((v) => v.videoWidth)).toBeGreaterThan(0)
  // An open field survives the updates that arrive every second.
  await press(page, 'Edit title')
  await page.getByLabel('Title that your friends see').fill('After Sundown')
  await page.waitForTimeout(1500)
  await press(page, 'Save title')
  await expect(page.getByRole('heading', { level: 1, name: 'After Sundown' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit title' })).toBeFocused()

  await openRoom()
  expect((await s.pc.room()).key).toBe(true)
  await press(page, 'Copy invitation')
  const { invite, pin } = await s.pc.room(),
    copied = await page.evaluate(() => navigator.clipboard.readText())
  for (const part of [invite.link, pin, 'After Sundown']) expect(copied).toContain(part)

  await expect(page.getByRole('button', { name: 'Start the movie' })).toBeDisabled()
  const sam = await viewer('Sam'),
    ana = await viewer('Ana')
  ana.other()
  sam.ready()
  await expect(page.getByText('2 of 8')).toBeVisible()
  await expect(page.getByText('Different file', { exact: true })).toBeVisible()
  await press(page, 'Start with 1, without Ana')
  await confirm('Start without them')
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  // Fast presses add up.
  await page.getByRole('button', { name: 'Forward 10 seconds' }).dblclick()
  await until(async () => (await s.pc.room()).clock.pos >= 20)
  await press(page, 'Pause')
  await expect(page.getByText('Paused for everybody')).toBeVisible()
  const slider = page.getByLabel('Movie position')
  // A drag that ends where it began must not freeze the position.
  await press(page, 'Play')
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  const bar = await slider.boundingBox(),
    shown = () => slider.inputValue().then(Number),
    y = bar.y + bar.height / 2,
    x = bar.x + 10 + ((bar.width - 20) * (await shown())) / 60
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 200, y, { steps: 4 })
  await page.mouse.move(x, y, { steps: 4 })
  await page.mouse.up()
  const from = await shown()
  await expect.poll(shown).toBeGreaterThan(from)
  await press(page, 'Pause')
  await expect(page.getByText('Paused for everybody')).toBeVisible()
  await slider.focus()
  await slider.press('Home')
  await until(async () => (await s.pc.room()).clock.pos === 0)
  await page.getByRole('button', { name: 'Forward 10 seconds' }).click()
  await until(async () => (await s.pc.room()).clock.pos === 10)
  await page.getByLabel('Who can pause and skip').selectOption('host')
  await until(async () => (await s.pc.room()).settings.control === 'host')

  // Another movie would interrupt people, so it asks.
  await press(page, 'Change movie')
  await expect(dialog()).toContainText('everybody')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Change movie' })).toBeFocused()
  await press(page, 'Remove Ana')
  await confirm('Remove Ana')
  await expect(page.getByText('1 of 8')).toBeVisible()

  await press(page, 'End the room')
  await confirm('End the room')
  await expect(page.getByText(/Stopped at 00:10 of/)).toBeVisible()
  await page.getByRole('button', { name: 'Choose this movie: After Sundown' }).click()
  await press(page, 'Open the room')
  await expect(page.getByAltText('QR code of the room link')).toBeVisible()
  ;(await viewer('Sam')).ready()
  await press(page, 'Continue at 00:10')
  await until(async () => (await s.pc.room()).clock.pos === 10)
  await page.getByRole('button', { name: 'Quit' }).click()
  await confirm('Quit UsFlix')
  await expect(page.getByRole('heading', { name: 'Good night' })).toBeVisible()
  await until(() => s.child.exitCode === 0)
})

test('the host decides who comes in and connects their own devices', async () => {
  await openRoom()
  const before = await s.pc.room()
  await page.getByLabel('Ask me before anyone joins').check()
  await until(async () => (await s.pc.room()).approval)
  const sam = await s.guest('Sam')
  await s.guest('Max')
  await expect(page).toHaveTitle(/Sam wants to join/)
  await press(page, 'Let in Sam')
  await press(page, 'No, do not let Max in')
  await expect(page.getByText('wants to join')).toHaveCount(0)
  expect((await s.pc.room()).people.map((p) => p.name)).toEqual(['Sam'])
  await s.connect(sam.cookie)
  await page.getByLabel('Lock the room').check()
  await expect(page.getByText('The room is locked')).toBeVisible()
  await press(page, 'New link')
  await confirm('Make a new link')
  await until(async () => (await s.pc.room()).invite.link !== before.invite.link)

  const [tab] = await Promise.all([context.waitForEvent('page'), press(page, 'Watch on this PC')])
  await tab.waitForURL(new RegExp(':' + (port + 1)))
  await expect(page.getByText('You, on this PC')).toBeVisible()
  await s.pc.post('/settings', { approval: false, locked: false })
  await press(page, 'Choose a movie')
  await expect(page.getByText('H.264 video')).toBeVisible()
  ;(await viewer('Ana')).ready()
  await expect(page.getByRole('button', { name: 'Start with 1, without Sam and this PC' })).toBeVisible()
  await press(page, 'Disconnect this PC')
  await confirm('Disconnect')
  await expect(page.getByRole('button', { name: 'Watch on this PC' })).toBeVisible()
  await press(page, 'Connect my phone')
  await expect(page.getByAltText('QR code that connects your phone')).toBeVisible()
  expect((await s.phone()).seat).toBe('phone')
  // The code disappears as soon as the phone has used it.
  await expect(dialog()).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Disconnect your phone' })).toBeVisible()
})

test('other rooms, settings, problems and a stopped server', async () => {
  const token = 'ab'.repeat(32)
  await press(page, 'Join another room')
  const field = page.getByLabel('Invitation')
  for (const [text, problem] of [
    ['http://room.example/#' + token, 'no UsFlix link'],
    ['https://room.example/#' + token + 'ab', 'no UsFlix link'],
    ['https://room.example/#host-' + token, 'own phone'],
  ]) {
    await field.fill(text)
    await confirm('Open the room')
    await expect(dialog()).toContainText(problem)
  }
  await field.fill(
    `See https://room.example/help first.\nThen https://room.example/#${token}\nPIN: 1234`,
  )
  const [room] = await Promise.all([context.waitForEvent('page'), confirm('Open the room')])
  await room.waitForURL('https://room.example/#' + token)
  await expect(dialog()).toHaveCount(0)

  await press(page, 'Settings')
  await page.getByLabel('Your name').fill('Minarul')
  await press(page, 'Save name')
  await expect(dialog()).toContainText('Saved.')
  expect((await s.pc.room()).hostName).toBe('Minarul')
  await page.getByRole('tab', { name: 'Help' }).click()
  await press(page, 'About and credits')
  await expect(dialog()).toContainText('created by Minarul Hoque')
  await expect(dialog().getByRole('row', { name: /^react 19/ })).toContainText('MIT')
  await press(page, 'Close')
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused()

  await page.getByLabel('Your ngrok key').fill('too short')
  await press(page, 'Save key')
  await expect(page.getByText('does not look like an ngrok key')).toBeVisible()
  await press(page, 'Do this later')
  await writeFile(chosen, movie + '.gone')
  await press(page, 'Choose a movie')
  await expect(page.getByText('cannot find that file')).toBeVisible()
  // A download that stopped halfway can never start.
  const half = join(s.dir, 'half.mp4')
  await writeFile(half, (await readFile(movie)).subarray(0, 100000))
  await writeFile(chosen, half)
  await press(page, 'Choose a movie')
  await expect(page.getByText('damaged or incomplete')).toBeVisible()
  await expect(page.getByText('cannot start this file')).toBeVisible()
  await press(page, 'Remove movie')
  // Without the Windows file window, the path can be pasted.
  await page.route('**/film/pick', (r) => r.fulfill({ status: 501, json: { error: 'failed' } }))
  await press(page, 'Choose a movie')
  await page.getByLabel('Path of the movie file').fill('"' + movie + '"')
  await press(page, 'Use this movie')
  await expect(page.getByText('H.264 video')).toBeVisible()

  for (const width of [1440, 1024, 768, 390, 360]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  }
  // Stops without a goodbye from this page, as if its window had been closed.
  await s.pc.post('/action/quit')
  await expect(page.getByRole('heading', { name: 'UsFlix is not running' })).toBeVisible({
    timeout: 15000,
  })
})

test('the ngrok key stays private and local links are never offered as invitations', async () => {
  const first = 'desk-first-key-1234567890',
    second = 'desk-second-key-1234567890',
    sent = []
  page.on('request', (r) => r.url().endsWith('/key') && sent.push(r.postDataJSON().key))
  const hidden = async (key) => {
    expect(await page.content()).not.toContain(key)
    expect(page.url()).toBe(s.pc.url + '/')
  }
  // Until the address is open, the server's own link only works on this PC.
  const offline = async () => {
    expect((await s.pc.room()).invite.link).toContain('127.0.0.1')
    expect(await page.content()).not.toContain('127.0.0.1:' + (port + 1))
    for (const name of ['Copy invitation', 'Copy link only', 'Copy PIN'])
      await expect(page.getByRole('button', { name })).toHaveCount(0)
    await expect(page.getByAltText('QR code of the room link')).toHaveCount(0)
  }
  const field = page.getByLabel('Your ngrok key')
  await expect(field).toHaveAttribute('type', 'password')
  await offline()
  await press(page, 'Save key')
  await expect(page.getByText('Paste your ngrok key first.')).toBeVisible()
  expect(sent).toEqual([])
  await field.fill(first)
  await press(page, 'Save key')
  await expect(page.getByRole('button', { name: 'Open the room' })).toBeVisible()
  await offline()
  await hidden(first)

  await press(page, 'Settings')
  await page.getByRole('tab', { name: 'Connection' }).click()
  await press(page, 'Change key')
  await expect(field).toHaveAttribute('type', 'password')
  await expect(field).toHaveValue('')
  await press(page, 'Save key')
  await expect(page.getByText('Paste your ngrok key first.')).toBeVisible()
  await field.fill(second)
  await press(page, 'Save key')
  await expect(page.getByRole('button', { name: 'Change key' })).toBeVisible()
  expect(sent).toEqual([first, second])
  for (const key of [first, second]) await hidden(key)
  await press(page, 'Close')
  await press(page, 'Open the room')
  await expect(page.getByAltText('QR code of the room link')).toBeVisible()
  await press(page, 'Settings')
  await page.getByRole('tab', { name: 'Connection' }).click()
  await expect(dialog()).toContainText('End the room first to change or forget it.')
  await expect(page.getByRole('button', { name: 'Change key' })).toHaveCount(0)
})
