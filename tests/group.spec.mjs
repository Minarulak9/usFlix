import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { io } from 'socket.io-client'
import {
  at,
  command,
  desk,
  differentCopy,
  fresh,
  gap,
  getReady,
  joinAs,
  joinHost,
  joinPc,
  offer,
  paused,
  pickFile,
  press,
  row,
} from './helpers.mjs'

const pc = desk(4290),
  site = 'http://127.0.0.1:4291'
const movie = process.env.USFLIX_MOVIE
const small = { viewport: { width: 360, height: 640 } },
  sideways = { width: 640, height: 360 }
test.skip(!movie, 'Set USFLIX_MOVIE to a 60 second H.264 MP4 with audio.')
test.setTimeout(150000)
let pages = []
const open = async (page) => {
  pages.push(await page)
  return page
}
// Keeps everything the server sent to this page.
const listen = (page) => {
  page.heard = []
  page.on('websocket', (ws) => ws.on('framereceived', (f) => page.heard.push(String(f.payload))))
}
const guest = (browser, name) => open(joinAs(browser, pc, name, { ...small, prepare: listen }))
const clock = async () => (await pc.room()).clock
const names = async () => (await pc.room()).people.map((p) => p.name)
const playing = (page) => expect.poll(() => paused(page), { timeout: 9000 }).toBe(false)
async function together(...group) {
  for (const p of group.slice(1))
    await expect.poll(() => gap(group[0], p), { timeout: 5000 }).toBeLessThan(0.3)
}
// From here on, every pause, jump or reload of the player is written down.
const watchPlayer = (page) =>
  page.locator('video').evaluate((v) => {
    window.interruptions = []
    for (const name of ['pause', 'seeking', 'emptied'])
      v.addEventListener(name, () => window.interruptions.push(name + ' at ' + v.currentTime))
  })
const interruptions = (page) => page.evaluate(() => window.interruptions)
// The same moment in several pages, so that nobody has seen what the others did.
async function atOnce(...pairs) {
  const when = Date.now() + 400
  await Promise.all(
    pairs.map(([page, label]) =>
      page.evaluate(
        async ([label, when]) => {
          await new Promise((done) => setTimeout(done, when - Date.now()))
          document.querySelector('.controls [aria-label="' + label + '"]')?.click()
        },
        [label, when],
      ),
    ),
  )
}
const options = async (page) => {
  await page.locator('footer').getByRole('button', { name: 'Options' }).click()
  return page.getByRole('dialog', { name: 'Options' })
}
const chat = (page) =>
  page
    .locator('footer')
    .getByText(/^(Chat|New message)$/)
    .click()

test.beforeEach(async () => {
  await fresh(pc)
  await pickFile('data/test-pick.txt', resolve(movie))
  expect((await pc.post('/film/pick')).body).toEqual({ picked: true })
})
test.afterEach(async () => {
  const errors = pages.flatMap((p) => p.errors)
  for (const p of pages) await p.context().close()
  pages = []
  await fresh(pc)
  expect(errors).toEqual([])
})

test('a group starts without everybody, grows, and stays together', async ({ browser }) => {
  const host = await open(joinPc(browser, pc)),
    ana = await guest(browser, 'Ana'),
    cleo = await guest(browser, 'Cleo')
  let ben

  await test.step('starting without somebody is an explicit choice', async () => {
    await getReady(host)
    await expect(host.getByRole('button', { name: 'Waiting for Ana and Cleo' })).toBeDisabled()
    await getReady(ana, movie)
    await expect(host.getByRole('button', { name: 'Waiting for Cleo' })).toBeDisabled()
    await expect(ana.getByRole('button', { name: /^Start/ })).toHaveCount(0)
    await press(host, 'Start without Cleo')
    for (const p of [host, ana]) await expect.poll(() => at(p), { timeout: 9000 }).toBeGreaterThan(0.3)
    await together(host, ana)
    await expect(host.getByText('2 watching')).toBeVisible()
    expect(await paused(cleo)).toBe(true)
  })
  const { rev } = await clock()
  for (const p of [host, ana]) await watchPlayer(p)

  await test.step('a wrong file on one phone is only that phone’s problem', async () => {
    await offer(cleo, await differentCopy(movie, test.info().outputPath('different.mp4')))
    await expect(cleo.getByRole('button', { name: 'Choose another file' })).toBeVisible()
    await expect(row(host, 'Cleo')).toContainText('Different file')
  })
  await test.step('late people arrive where the others are', async () => {
    ben = await guest(browser, 'Ben')
    await getReady(ben, movie)
    await playing(ben)
    await together(host, ben)
    await getReady(cleo, movie)
    await playing(cleo)
    await together(host, ana, ben, cleo)
    await expect(ana.getByText('4 watching')).toBeVisible()
    // Nothing of all this reached the people who were already watching.
    expect(await interruptions(host)).toEqual([])
    expect(await interruptions(ana)).toEqual([])
    expect((await clock()).rev).toBe(rev)
  })
  await test.step('one phone that stops does not stop a group', async () => {
    await ben.locator('video').evaluate((v) => v.pause())
    await expect(row(host, 'Ben')).toContainText('Away')
    await expect(host.getByText('3 watching')).toBeVisible()
    await host.waitForTimeout(3500)
    expect(await interruptions(host)).toEqual([])
    expect(await interruptions(ana)).toEqual([])
    await press(ben, 'Rejoin the movie')
    await playing(ben)
    await together(host, ben)
    expect((await clock()).rev).toBe(rev)
  })
  await test.step('everybody sees who wrote something', async () => {
    await chat(ana)
    await ana.getByRole('textbox', { name: 'Message' }).fill('Best scene ever')
    await ana.getByRole('textbox', { name: 'Message' }).press('Enter')
    await expect(ben.locator('.toast p')).toHaveText('Ana Best scene ever')
    await chat(ben)
    await ben.getByRole('textbox', { name: 'Message' }).fill('It really is')
    await ben.getByRole('textbox', { name: 'Message' }).press('Enter')
    const line = (p, text) => p.locator('.message', { hasText: text }).locator('.by')
    await chat(host)
    await expect(line(host, 'Best scene ever')).toHaveText('Ana')
    await expect(line(host, 'It really is')).toHaveText('Ben')
    await expect(line(ana, 'It really is')).toHaveText('Ben')
    // Your own words need no name.
    await expect(line(ana, 'Best scene ever')).toHaveCount(0)
    for (const p of [host, ana, ben]) await press(p, 'Close chat')
  })
  await test.step('two people press at the same moment', async () => {
    const all = [host, ana, ben, cleo]
    await command(pc, 'seek', { pos: 25 })
    await together(...all)
    await atOnce([ana, 'Pause'], [ben, 'Pause'])
    for (const p of all) await expect.poll(() => paused(p)).toBe(true)
    const { pos } = await clock()
    expect(pos).toBeGreaterThan(24.9)
    await atOnce([ana, 'Forward 10 seconds'], [ben, 'Back 10 seconds'])
    await expect.poll(async () => Math.abs((await clock()).pos - pos)).toBeCloseTo(10, 1)
    // Long enough for a second attempt of whoever came later.
    await host.waitForTimeout(800)
    const end = await clock()
    expect(Math.abs(end.pos - pos)).toBeCloseTo(10, 1)
    for (const p of all) {
      await expect.poll(async () => Math.abs((await at(p)) - end.pos)).toBeLessThan(0.1)
      expect(await paused(p)).toBe(true)
    }
  })
  await test.step('one speed for everybody', async () => {
    const all = [host, ana, ben, cleo]
    await command(pc, 'seek', { pos: 10 })
    await press(await options(ana), '1.5×')
    await press(ana, 'Close options')
    await expect.poll(async () => (await clock()).speed).toBe(1.5)
    await command(pc, 'play')
    for (const p of all) await playing(p)
    await together(...all)
    const [from, began] = [await at(cleo), Date.now()]
    await cleo.waitForTimeout(3000)
    const factor = (((await at(cleo)) - from) * 1000) / (Date.now() - began)
    expect(factor).toBeGreaterThan(1.35)
    expect(factor).toBeLessThan(1.65)
    await together(...all)
    const box = await options(ben)
    await expect(box.getByRole('button', { name: '1.5×' })).toHaveAttribute('aria-pressed', 'true')
    await press(box, '1×')
    await press(ben, 'Close options')
    for (const p of all)
      await expect
        .poll(() => p.locator('video').evaluate((v) => Math.abs(v.playbackRate - 1)))
        .toBeLessThan(0.04)
  })
})

test('the host decides who may control the movie and who may stay', async ({ browser }) => {
  const host = await open(joinPc(browser, pc)),
    ana = await guest(browser, 'Ana'),
    ben = await guest(browser, 'Ben'),
    cleo = await guest(browser, 'Cleo')
  await getReady(host)
  for (const p of [ana, ben, cleo]) await getReady(p, movie)
  await press(host, 'Start together')
  for (const p of [host, ana, ben, cleo]) await playing(p)

  await test.step('a forged command is refused by the server itself', async () => {
    // Cleo's own place, but with a program instead of the page.
    const [cookie] = await cleo.context().cookies(site)
    await cleo.close()
    await expect(row(host, 'Cleo')).toContainText('Reconnecting')
    const { film } = await pc.room()
    const socket = io(site, {
      forceNew: true,
      reconnection: false,
      transports: ['websocket'],
      auth: { protocol: 3, loaded: film.sample },
      extraHeaders: { cookie: 'usflix=' + cookie.value, origin: site },
    })
    try {
      await once(socket, 'connect')
      socket.emit('file', { bytes: film.bytes, sample: film.sample, duration: film.duration })
      socket.emit('ready', true)
      const send = async (action, more) =>
        socket
          .timeout(3000)
          .emitWithAck('command', { action, rev: (await clock()).rev, film: film.version, ...more })
      // This device may control the movie, so the refusals below have only one reason.
      expect(await send('seek', { pos: 5 })).toEqual({ ok: true })
      expect((await pc.post('/settings', { control: 'host' })).status).toBe(204)
      const before = await clock()
      for (const [action, more] of [
        ['pause'],
        ['break'],
        ['seek', { pos: 50 }],
        ['speed', { speed: 2 }],
        ['seek', { pos: 50, seat: 'pc', host: true, id: (await pc.room()).people[0].id }],
      ])
        expect(await send(action, more), action).toEqual({ error: 'denied' })
      expect(await clock()).toEqual(before)
    } finally {
      socket.close()
    }
  })
  await test.step('guests see that only the host controls the movie', async () => {
    for (const name of ['Pause', 'Back 10 seconds', 'Forward 10 seconds'])
      await expect(ana.getByRole('button', { name, exact: true })).toBeDisabled()
    await expect(ana.getByLabel('Movie position')).toBeDisabled()
    const box = await options(ana)
    await expect(box.getByText('Subtitles', { exact: true })).toBeVisible()
    await expect(box.getByText('Speed for everyone')).toHaveCount(0)
    await press(ana, 'Close options')
    const { rev } = await clock()
    await ana.keyboard.press('k')
    await ana.keyboard.press('ArrowRight')
    await ana.waitForTimeout(700)
    expect((await clock()).rev).toBe(rev)
    await press(host, 'Pause')
    for (const p of [ana, ben]) await expect.poll(() => paused(p)).toBe(true)
  })
  await test.step('the host’s phone is a remote control', async () => {
    const remote = await open(joinHost(browser, pc, small))
    await press(remote, 'Use as a remote control')
    await expect(row(remote, 'Remote control')).toBeVisible()
    await expect(ana.locator('.seats .person')).toHaveCount(5)
    await press(remote, 'Play')
    for (const p of [host, ana, ben]) await playing(p)
    expect(await paused(remote)).toBe(true)
    const from = (await clock()).pos
    await press(remote, 'Forward 10 seconds')
    await expect.poll(async () => (await clock()).pos).toBeGreaterThan(from + 9.5)
    await together(host, ana, ben)
    await press(remote, 'Pause')
    for (const p of [host, ana, ben]) await expect.poll(() => paused(p)).toBe(true)
    await press(remote, 'Play')
    for (const p of [host, ana, ben]) await playing(p)
  })
  await test.step('controls come back for everyone', async () => {
    await pc.post('/settings', { control: 'everyone' })
    await expect(ana.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled()
  })
  await test.step('a removed guest is told so and cannot come back', async () => {
    const { people, invite, pin } = await pc.room(),
      { rev } = await clock()
    await pc.post('/people/' + people.find((p) => p.name === 'Ben').id + '/remove')
    await expect(ben.getByText('The host removed this device from the room.')).toBeVisible()
    await expect(ben.getByText('Disconnected')).toBeVisible()
    expect(await paused(ben)).toBe(true)
    await expect(ben.locator('.content button')).toHaveCount(0)
    await expect(row(ana, 'Ben')).toHaveCount(0)
    // The right invitation and PIN do not help in the same browser.
    await ben.goto(invite.link)
    await ben.getByLabel('Your name').fill('Somebody else')
    await ben.getByLabel('Room PIN').fill(pin)
    await press(ben, 'Join room')
    await expect(ben.getByRole('alert')).toHaveText('The host removed this device from the room.')
    expect((await names()).sort()).toEqual(['Ana', 'Cleo', 'Host', 'Host'])
    expect((await clock()).rev).toBe(rev)
    for (const p of [host, ana]) expect(await paused(p)).toBe(false)
  })
})

test('surprises, subtitles and habits belong to one person', async ({ browser }) => {
  const host = await open(joinPc(browser, pc)),
    ana = await guest(browser, 'Ana'),
    ben = await guest(browser, 'Ben'),
    cleo = await guest(browser, 'Cleo')

  await test.step('a surprise reaches only the person it is for', async () => {
    const secret = 'Only for your eyes, dear Ana',
      caption = 'Our secret beach'
    const send = async (kind, text) => {
      await press(host, kind)
      if (kind === 'Photo') {
        await host.getByLabel(/Choose a photo/).setInputFiles('design/UsFlix-Player.png')
        await expect(host.getByAltText('Chosen photo')).toBeVisible()
      }
      await host.getByRole('textbox').fill(text)
      // With several guests, nothing goes out before one is chosen.
      await expect(host.getByRole('button', { name: 'Send now' })).toBeDisabled()
      await host.getByRole('group', { name: 'Who is it for?' }).getByText('Ana').click()
      await press(host, 'Send now')
      await expect(host.locator('.planRow', { hasText: text })).toContainText('For Ana · Delivered', {
        timeout: 10000,
      })
    }
    await press(host, 'Surprises')
    await send('Letter', secret)
    await expect(ana.locator('.giftCard')).toContainText('A letter for you')
    await ana.locator('.openGift').click()
    await expect(ana.getByRole('dialog')).toContainText(secret)
    await press(ana, 'Close')
    await send('Photo', caption)
    await expect(ana.locator('.giftCard.photo')).toContainText(caption)
    await press(ana, 'Dismiss surprise')
    await press(host, 'Close surprises')

    // Listening works, so silence below means that nothing was sent.
    const photo = ana.heard.join('\n').match(/"photo":"([0-9a-f]{64})"/)?.[1]
    expect(photo).toBeTruthy()
    for (const text of [secret, caption]) expect(ana.heard.join('\n')).toContain(text)
    const load = (p) => p.evaluate(async (id) => (await fetch('/api/photos/' + id)).status, photo)
    expect(await load(ana)).toBe(200)
    for (const p of [ben, cleo]) {
      const heard = p.heard.join('\n')
      expect(heard).toContain('"people"')
      for (const text of [secret, caption, photo]) expect(heard).not.toContain(text)
      expect(await load(p)).toBe(404)
      await expect(p.locator('.reveal, .pendingGift')).toHaveCount(0)
      await chat(p)
      await expect(p.getByText('No messages yet.')).toBeVisible()
      await press(p, 'Close chat')
    }
  })

  await getReady(host)
  for (const p of [ana, ben, cleo]) await getReady(p, movie)
  await press(host, 'Start together')
  const all = [host, ana, ben, cleo]
  for (const p of all) await playing(p)

  await test.step('subtitles appear at their moment, as plain text, on one device', async () => {
    const srt = `1
00:00:21,000 --> 00:00:23,000
<i>Where</i> were you? <img src=x onerror="window.hacked = 1">

2
00:00:24,000 --> 00:00:26,000
&lt;img src=x onerror="window.hacked = 1"&gt;
`.replace(/\n/g, '\r\n')
    const box = await options(ana)
    await box
      .getByLabel('Choose subtitles')
      .setInputFiles({ name: 'movie.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(srt) })
    await expect(box.getByLabel('movie.srt')).toBeChecked()
    await press(ana, 'Close options')
    await command(pc, 'seek', { pos: 19.5 })
    await expect.poll(() => at(ana)).toBeGreaterThan(19.4)
    const seen = await ana.evaluate(
      () =>
        new Promise((done) => {
          const seen = [],
            video = document.querySelector('video')
          const look = () => {
            const line = document.querySelector('.subtitle')
            seen.push([video.currentTime, line?.textContent ?? '', line?.childElementCount ?? 0])
            if (video.currentTime < 27) requestAnimationFrame(look)
            else done(seen)
          }
          look()
        }),
    )
    const first = 'Where were you?',
      second = '<img src=x onerror="window.hacked = 1">'
    for (const [text, from, to] of [
      [first, 21, 23],
      [second, 24, 26],
    ]) {
      const times = seen.filter((s) => s[1] === text).map((s) => s[0])
      expect(times.length, text).toBeGreaterThan(0)
      // Browsers announce a subtitle up to a quarter of a second late.
      expect(times[0]).toBeGreaterThan(from - 0.1)
      expect(times[0]).toBeLessThan(from + 0.5)
      expect(times.at(-1)).toBeGreaterThan(to - 0.1)
      expect(times.at(-1)).toBeLessThan(to + 0.5)
    }
    expect(new Set(seen.map((s) => s[1]))).toEqual(new Set(['', first, second]))
    expect(seen.every((s) => s[2] === 0)).toBe(true)
    expect(await ana.evaluate(() => window.hacked)).toBeUndefined()
    await expect((await options(ben)).getByText('movie.srt')).toHaveCount(0)
    await press(ben, 'Close options')
  })
  await test.step('a double tap can skip instead of sending a heart', async () => {
    await press(await options(ben), 'Skips 10 seconds')
    await press(ben, 'Close options')
    await ana.evaluate(() => {
      window.hearts = 0
      new MutationObserver((all) => {
        for (const m of all) window.hearts += m.addedNodes.length
      }).observe(document.querySelector('.floats'), { childList: true })
    })
    await ben.setViewportSize(sideways)
    await expect(ben.locator('main.wide')).toBeVisible()
    await command(pc, 'pause')
    const { pos } = await clock()
    // Sent together, because a busy PC could otherwise turn them into two single taps.
    const twice = (x) => Promise.all([ben.touchscreen.tap(x, 130), ben.touchscreen.tap(x + 2, 131)])
    await twice(500)
    await expect.poll(async () => (await clock()).pos).toBeCloseTo(pos + 10, 1)
    await together(...all)
    await ben.waitForTimeout(500)
    await twice(120)
    await expect.poll(async () => (await clock()).pos).toBeCloseTo(pos, 1)
    await together(...all)
    expect(await ana.evaluate(() => window.hearts)).toBe(0)
    await ben.setViewportSize(small.viewport)
  })
  await test.step('a reloaded page chooses the file again and rejoins', async () => {
    await command(pc, 'seek', { pos: 5 })
    await command(pc, 'play')
    for (const p of all) await playing(p)
    const { rev } = await clock()
    await cleo.reload()
    await expect(cleo.getByRole('button', { name: 'Choose local file' })).toBeEnabled()
    await expect(row(host, 'Cleo')).toContainText('Choosing the file again')
    await expect(row(cleo, 'Cleo')).toContainText('You')
    await getReady(cleo, movie)
    await playing(cleo)
    await together(...all)
    expect((await clock()).rev).toBe(rev)
    expect(await names()).toEqual(['Host', 'Ana', 'Ben', 'Cleo'])
  })
})
test('a shared gift, a voice message and a room without extras', async ({ browser }) => {
  const shots = process.env.SHOTS
  const shot = (p, name) => shots && p.screenshot({ path: shots + '/' + name + '.png' })
  const host = await open(joinPc(browser, pc)),
    ana = await guest(browser, 'Ana'),
    ben = await guest(browser, 'Ben'),
    cleo = await guest(browser, 'Cleo')
  await getReady(host)
  for (const p of [ana, ben, cleo]) await getReady(p, movie)
  await press(host, 'Start together')
  const all = [host, ana, ben, cleo]
  for (const p of all) await playing(p)
  await watchPlayer(ana)

  await test.step('two people get the same gift, and the third learns nothing', async () => {
    await press(host, 'Surprises')
    await press(host, 'Letter')
    await host.getByRole('textbox').fill('For my two favourites')
    const people = host.getByRole('group', { name: 'Who is it for?' })
    await people.getByText('Everyone').click()
    await expect(people.locator('[aria-pressed=true]')).toHaveCount(4)
    await people.getByText('Cleo').click()
    await expect(people.locator('[aria-pressed=true]')).toHaveCount(2)
    await shot(host, 'recipients')
    await press(host, 'Send now')
    await expect(host.locator('.planRow')).toContainText('For Ana and Ben · Delivered')
    await shot(host, 'delivered')
    for (const p of [ana, ben]) await expect(p.locator('.giftCard')).toContainText('A letter for you')
    // Neither of them sees who else received it.
    const benId = (await pc.room()).people.find((p) => p.name === 'Ben').id
    const gift = ana.heard.find((m) => m.includes('"gift"'))
    expect(gift).toContain('favourites')
    expect(gift).not.toContain(benId)
    expect(cleo.heard.join('\n')).not.toContain('favourites')
    for (const p of [ana, ben]) await press(p, 'Dismiss surprise')
    await press(host, 'Close surprises')
    await chat(host)
    await expect(host.locator('.thread')).toContainText('For Ana and Ben')
    await expect(host.locator('.keepsake')).toHaveCount(1)
    await press(host, 'Close chat')
  })

  await test.step('a voice message lowers only the listener’s movie', async () => {
    const before = (await clock()).rev
    await ben.evaluate(async () => {
      const seconds = 3,
        size = seconds * 32000,
        data = new DataView(new ArrayBuffer(44 + size))
      const text = (i, s) => [...s].forEach((c, n) => data.setUint8(i + n, c.charCodeAt(0)))
      text(0, 'RIFF')
      data.setUint32(4, 36 + size, true)
      text(8, 'WAVEfmt ')
      data.setUint32(16, 16, true)
      data.setUint16(20, 1, true)
      data.setUint16(22, 1, true)
      data.setUint32(24, 16000, true)
      data.setUint32(28, 32000, true)
      data.setUint16(32, 2, true)
      data.setUint16(34, 16, true)
      text(36, 'data')
      data.setUint32(40, size, true)
      await fetch('/api/notes', { method: 'POST', body: new Blob([data.buffer], { type: 'audio/wav' }) })
    })
    const sound = (p) => p.locator('video').evaluate((v) => [v.volume, v.muted])
    await ana.locator('.voicePop .voiceNote').click()
    await expect.poll(async () => (await sound(ana))[0]).toBeCloseTo(0.15)
    expect(await sound(ana)).toEqual([expect.closeTo(0.15), false])
    expect(await sound(cleo)).toEqual([1, false])
    await expect.poll(() => sound(ana), { timeout: 9000 }).toEqual([1, false])
    expect((await clock()).rev).toBe(before)
  })

  await test.step('many reactions do not hold up a jump', async () => {
    await chat(ben)
    await press(ben, 'Emoji and GIFs')
    const spam = ben.evaluate(async () => {
      const heart = document.querySelector('[aria-label="Send heart"]')
      for (let i = 0; i < 60; i++) {
        heart.click()
        await new Promise((r) => setTimeout(r, 15))
      }
    })
    const { rev } = await clock()
    // A tap also hides the buttons when they are still there from the step before.
    await expect(cleo.locator('.frame.clean')).toHaveCount(1)
    await cleo.locator('video').click({ position: { x: 24, y: 24 } })
    await cleo.locator('.controls').getByLabel('Forward 10 seconds').click()
    await expect.poll(async () => (await clock()).rev, { timeout: 1500 }).toBeGreaterThan(rev)
    await spam
    // Up to half a second closes at 3% more speed, which takes a while but shows no second jump.
    for (const p of [ana, ben, cleo])
      await expect.poll(() => gap(host, p), { timeout: 15000 }).toBeLessThan(0.2)
  })

  await test.step('without extras the words still arrive', async () => {
    await pc.post('/settings', { extras: false })
    for (const p of [ana, ben]) await expect(p.getByLabel('Hold to talk')).toHaveCount(0)
    await expect(ben.getByLabel('Send a photo')).toHaveCount(0)
    await expect(ben.getByRole('button', { name: 'GIFs' })).toHaveCount(0)
    await ben.getByLabel('Message', { exact: true }).fill('Only words now')
    await press(ben, 'Send message')
    await shot(ben, 'words-only')
    await chat(cleo)
    await expect(cleo.locator('.thread')).toContainText('Only words now')
    await pc.post('/settings', { extras: true })
    await expect(ben.getByLabel('Send a photo')).toHaveCount(1)
  })
  expect((await interruptions(ana)).filter((x) => !x.startsWith('seeking'))).toEqual([])
  if (shots) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    await page.goto('http://127.0.0.1:4290')
    await page.getByText('Room options').scrollIntoViewIfNeeded()
    await page.screenshot({ path: shots + '/desk.png', fullPage: true })
    await page.close()
  }
})
