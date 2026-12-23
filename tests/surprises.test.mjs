import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { io } from 'socket.io-client'
import { Surprises, jpegSize } from '../dist/server/surprises.js'

// A header is enough for the server, which reads the size and never decodes the picture.
const jpeg = (w = 40, h = 30) =>
  Buffer.from([
    255,
    216,
    255,
    224,
    0,
    4,
    0,
    0,
    255,
    192,
    0,
    11,
    8,
    h >> 8,
    h & 255,
    w >> 8,
    w & 255,
    1,
    1,
    17,
    0,
    255,
    217,
  ])
const folder = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'usflix-surprises-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const movie = { started: true, position: 10, duration: 100 }
const here = { online: true, ready: true }
const plan = (id, more = {}) => ({
  id: 'surprise-' + id,
  kind: 'letter',
  text: 'secret ' + id,
  at: null,
  mode: 'draft',
  ...more,
})
function setup(t, db = new DatabaseSync(':memory:'), dir = folder(t)) {
  const box = new Surprises(db, dir),
    sent = []
  let clock = 0
  const run = (guest = here, reply = true) => {
    clock += 10000
    box.pump(
      guest,
      (gift, done) => {
        sent.push(gift)
        if (reply !== null) done(reply)
      },
      clock,
    )
  }
  const status = (id) => box.list().find((s) => s.id === 'surprise-' + id)?.status
  const at = (id, seconds) => box.save(plan(id, { at: seconds, mode: 'schedule' }), movie)
  return { box, db, dir, sent, run, status, at }
}

test('a surprise follows the movie, fires once and ignores rewinds', (t) => {
  const { box, sent, run, status, at } = setup(t)
  assert.equal(at(1, 30), null)
  for (const p of [10, 29.9, 29.9]) box.advance(p)
  run()
  assert.equal(sent.length, 0)
  box.advance(30.2)
  run()
  assert.equal(sent[0].text, 'secret 1')
  assert.equal(status(1), 'received')
  box.jump(5)
  box.advance(31)
  run()
  assert.equal(sent.length, 1)
})
test('seeking or resuming past a surprise skips it and the host can send it', (t) => {
  const { box, sent, run, status, at } = setup(t)
  at(1, 30)
  at(2, 50)
  at(3, 100)
  box.jump(50)
  box.advance(50)
  assert.deepEqual([status(1), status(2), status(3)], ['skipped', 'waiting', 'scheduled'])
  run()
  box.save(plan(1, { mode: 'now' }), movie)
  run()
  // The very last second still counts.
  box.advance(100)
  run()
  assert.deepEqual(
    sent.map((g) => g.text),
    ['secret 2', 'secret 1', 'secret 3'],
  )
})
test('deliveries wait for the guest, come one at a time and retry with the same ID', (t) => {
  const { box, sent, run, status, at } = setup(t)
  at(1, 20)
  at(2, 21)
  box.advance(25)
  run({ online: false, ready: false })
  run({ online: true, ready: false })
  assert.equal(sent.length, 0)
  run(here, null)
  run()
  assert.equal(sent.length, 1)
  assert.equal(box.cancel('surprise-1'), 'busy')
  assert.equal(status(2), 'waiting')
  const other = setup(t)
  other.at(1, 20)
  other.box.advance(20)
  other.run(here, false)
  assert.equal(other.status(1), 'waiting')
  other.run()
  assert.equal(other.sent[0].id, other.sent[1].id)
  other.box.save(plan(1, { mode: 'now' }), movie)
  other.run()
  assert.notEqual(other.sent[2].id, other.sent[0].id)
})
test('plans are validated and can be cancelled, edited or removed', (t) => {
  const { box, status, at } = setup(t)
  assert.equal(at(1, 10), 'past')
  assert.equal(at(1, 101), 'range')
  for (const bad of [
    null,
    plan(1, { kind: 'song' }),
    plan(1, { text: 'x'.repeat(1501) }),
    plan(1, { at: NaN, mode: 'schedule' }),
    plan(1, { mode: 'schedule' }),
    plan(1, { text: ' ', mode: 'now' }),
    plan(1, { kind: 'photo', mode: 'now' }),
    plan(1, { kind: 'photo', photo: '../private' }),
  ])
    assert.equal(box.save(bad, movie), 'invalid')
  assert.equal(at(1, 40), null)
  assert.equal(at(1, 60), null)
  box.advance(50)
  assert.equal(status(1), 'scheduled')
  box.advance(60)
  assert.equal(box.save(plan(1), movie), 'busy')
  assert.equal(box.cancel('surprise-1'), null)
  assert.equal(status(1), 'draft')
  assert.equal(box.remove('surprise-1'), null)
  assert.equal(box.remove('surprise-1'), 'missing')
})
test('a restart keeps drafts, clears sent gifts and leaves other files alone', async (t) => {
  const { box, db, dir, run, at } = setup(t)
  writeFileSync(join(dir, 'holiday.jpg'), 'mine')
  const [kept, sent] = [await box.addPhoto(jpeg()), await box.addPhoto(jpeg())]
  assert.equal(await box.addPhoto(Buffer.from('<svg onload=alert(1)>........')), null)
  assert.equal(await box.addPhoto(jpeg(5000, 10)), null)
  assert.deepEqual(jpegSize(jpeg()), { w: 40, h: 30 })
  box.save(plan(1, { kind: 'photo', photo: kept }), movie)
  box.save(plan(2, { kind: 'photo', photo: sent, mode: 'now' }), movie)
  at(3, 70)
  assert.equal(await box.photo(sent, false), null)
  run()
  assert.ok(await box.photo(sent, false))
  assert.equal(await box.photo(kept, false), null)
  assert.ok(await box.photo(kept, true))
  const again = setup(t, db, dir)
  assert.deepEqual(
    again.box.list().map((s) => [s.id, s.status, s.at]),
    [
      ['surprise-1', 'draft', null],
      ['surprise-3', 'draft', 70],
    ],
  )
  await new Promise((r) => setTimeout(r, 100))
  assert.deepEqual(readdirSync(dir).sort(), [kept + '.jpg', 'holiday.jpg'].sort())
})
test('the guest learns nothing before the reveal', { timeout: 15000 }, async (t) => {
  const desk = 'http://127.0.0.1:4270',
    room = 'http://127.0.0.1:4271'
  const child = spawn(process.execPath, ['dist/server/main.js'], {
    env: {
      ...process.env,
      DESK_PORT: '4270',
      ROOM_PORT: '4271',
      USFLIX_DB: ':memory:',
      USFLIX_SURPRISES: folder(t),
      USFLIX_KEY_FILE: join(folder(t), 'ngrok.key'),
    },
    windowsHide: true,
  })
  t.after(() => child.kill())
  // Fail at once when the server cannot start.
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => Promise.reject(Error('Server stopped'))),
  ])
  const links = async () => (await fetch(desk + '/room')).json()
  async function sit(link) {
    const r = await fetch(room + '/api/join', {
      method: 'POST',
      headers: { origin: room, 'Content-Type': 'application/json' },
      body: JSON.stringify({ invite: link.split('#')[1] }),
    })
    return r.headers.get('set-cookie').split(';')[0]
  }
  async function connect(cookie) {
    const s = io(room, {
      forceNew: true,
      extraHeaders: { cookie, origin: room },
      transports: ['websocket'],
      reconnection: false,
    })
    t.after(() => s.close())
    s.heard = []
    s.onAny((name, ...args) => s.heard.push([name, args[0]]))
    s.on('state', (v) => (s.view = v))
    await once(s, 'state')
    return s
  }
  const call = (cookie, method, path, body, type = 'application/json') =>
    fetch(room + path, {
      method,
      headers: { origin: room, cookie, ...(body ? { 'Content-Type': type } : {}) },
      body: body && (type === 'application/json' ? JSON.stringify(body) : body),
    })
  const wait = async (check) => {
    for (let i = 0; i < 60; i++) {
      if (check()) return
      await new Promise((r) => setTimeout(r, 50))
    }
    assert.fail('Timed out')
  }
  const first = await links()
  const [host, guest] = [await sit(first.host), await sit(first.guest)]
  const a = await connect(host),
    b = await connect(guest)
  const { id: photo } = await (await call(host, 'POST', '/api/photos', jpeg(), 'image/jpeg')).json()
  const file = { sample: 'c'.repeat(64), bytes: 1000, duration: 60 }
  for (const s of [a, b]) {
    s.emit('file', file)
    s.emit('ready', true)
  }
  await wait(() => a.view.seats.host.ready && a.view.seats.guest.ready)
  const secret = plan('hidden', {
    kind: 'photo',
    text: 'our first trip',
    photo,
    at: 40,
    mode: 'schedule',
  })
  assert.equal((await call(host, 'POST', '/api/surprises', secret)).status, 204)
  await wait(() => a.heard.some(([n, v]) => n === 'surprises' && v[0]?.status === 'scheduled'))
  for (const [method, path, body] of [
    ['POST', '/api/surprises', secret],
    ['POST', '/api/surprises/' + secret.id + '/cancel'],
    ['POST', '/api/surprises/unknown-id/cancel'],
    ['DELETE', '/api/surprises/' + secret.id],
    ['GET', '/api/photos/' + photo],
    ['GET', '/api/photos/' + 'a'.repeat(64)],
  ])
    assert.equal((await call(guest, method, path, body)).status, 404, method + path)
  assert.equal((await call(guest, 'POST', '/api/photos', jpeg(), 'image/jpeg')).status, 404)
  const leaked = JSON.stringify(b.heard)
  for (const word of [secret.id, photo, 'first trip', 'surprise', 'scheduled'])
    assert.ok(!leaked.includes(word), word)

  a.emit('command', { action: 'play', rev: a.view.clock.rev })
  await wait(() => a.view.clock.started)
  a.emit('command', { action: 'seek', pos: 40, rev: a.view.clock.rev })
  const [gift, ack] = await once(b, 'gift')
  assert.equal(gift.text, 'our first trip')
  assert.notEqual(gift.id, secret.id)
  ack()
  assert.equal((await call(guest, 'GET', '/api/photos/' + photo)).status, 200)
  await wait(() => a.heard.some(([n, v]) => n === 'gifts' && v.length === 1))
  assert.ok(!a.heard.some(([n]) => n === 'gift'))
  assert.ok(!b.heard.some(([n]) => n === 'surprises'))

  // A new guest link must not open what was revealed to the previous visitor.
  await fetch(desk + '/action/guest', { method: 'POST', headers: { origin: desk } })
  const next = await sit((await links()).guest)
  const c = await connect(next)
  assert.deepEqual(c.heard.find(([n]) => n === 'gifts')[1], [])
  assert.equal((await call(next, 'GET', '/api/photos/' + photo)).status, 404)
})
