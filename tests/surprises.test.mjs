import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Surprises, jpegSize } from '../dist/server/surprises.js'
import { serve, until } from './server.mjs'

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
const here = { id: 'sam', online: true, ready: true }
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
  const run = (guests = [here], reply = true) => {
    clock += 10000
    box.pump(
      guests,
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
  run([{ ...here, online: false, ready: false }])
  run([{ ...here, ready: false }])
  assert.equal(sent.length, 0)
  run([here], null)
  run()
  assert.equal(sent.length, 1)
  assert.equal(box.cancel('surprise-1'), 'busy')
  assert.equal(status(2), 'waiting')
  const other = setup(t)
  other.at(1, 20)
  other.box.advance(20)
  other.run([here], false)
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
  assert.equal(await box.photo(sent, 'sam'), null)
  run()
  assert.ok(await box.photo(sent, 'sam'))
  assert.equal(await box.photo(kept, 'sam'), null)
  assert.ok(await box.photo(kept))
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
test('in a group every surprise reaches only the chosen people', async (t) => {
  const { box, sent, run, status } = setup(t)
  const sam = here,
    ana = { id: 'ana', online: true, ready: true },
    names = ['sam', 'ana']
  const save = (id, more) => box.save(plan(id, { mode: 'now', ...more }), movie, names)
  for (const to of [['stranger'], ['sam', 'stranger'], 'sam', []])
    assert.equal(save(1, { to }), 'invalid')
  assert.equal(save(1), 'nobody')
  assert.equal(save(1, { mode: 'draft' }), null)
  const photo = await box.addPhoto(jpeg())
  save(1, { to: ['sam'] })
  save(2, { to: ['ana'], kind: 'photo', photo })
  run([{ ...sam, online: false }, ana])
  run([{ ...sam, online: false }, ana])
  assert.deepEqual(
    sent.map((g) => [g.to, g.text]),
    [[['ana'], 'secret 2']],
  )
  assert.equal(await box.photo(photo, 'sam'), null)
  assert.ok(await box.photo(photo, 'ana'))
  assert.deepEqual([box.releasedTo('ana').length, box.releasedTo('sam').length], [1, 0])
  // Whoever stays or joins after Sam never receives what was for Sam.
  box.guestLeft('sam')
  assert.equal(status(1), 'draft')
  run([ana])
  assert.equal(sent.length, 1)
  box.guestLeft('ana')
  assert.equal(await box.photo(photo, 'ana'), null)
})
test('a gift for several people arrives together and is retried for each of them', async (t) => {
  const { box, run, status } = setup(t)
  const people = (more = {}) =>
    ['sam', 'ana', 'leo'].map((id) => ({ id, online: true, ready: true, ...more[id] }))
  const names = ['sam', 'ana', 'leo'],
    item = () => box.list()[0],
    sent = []
  let refuse = 'ana'
  const pump = (guests, now) =>
    box.pump(guests, (gift, done) => (sent.push(gift), done(gift.to[0] !== refuse)), now)
  const photo = await box.addPhoto(jpeg())
  const gift = { kind: 'photo', photo, to: ['sam', 'ana'], mode: 'now' }
  assert.equal(box.save(plan(1, gift), movie, names), null)
  pump(people(), 1000)
  // Both at once, and Leo hears nothing.
  assert.deepEqual(
    sent.map((g) => g.to[0]),
    ['sam', 'ana'],
  )
  assert.notEqual(sent[0].id, sent[1].id)
  assert.deepEqual([status(1), item().got], ['waiting', ['sam']])
  assert.equal(await box.photo(photo, 'leo'), null)
  refuse = ''
  pump(people(), 3000)
  assert.deepEqual([sent.length, sent[2].id === sent[1].id], [3, true])
  assert.equal(status(1), 'received')
  // The host sees one gift for both. A guest finds only their own name.
  assert.deepEqual(
    box.delivered().map((g) => g.to),
    [['sam', 'ana']],
  )
  assert.deepEqual(
    box.releasedTo('ana').map((g) => g.to),
    [['ana']],
  )

  // Taking it back while one of them is away keeps it for whoever has it.
  const second = plan(2, { ...gift, to: names })
  box.save(second, movie, names)
  pump(people({ ana: { online: false }, leo: { online: false } }), 60000)
  assert.equal(box.cancel(second.id), null)
  assert.deepEqual([status(2), box.list()[1].to], ['received', ['sam']])
  assert.equal(await box.photo(photo, 'leo'), null)
  assert.ok(await box.photo(photo, 'ana'))

  // Somebody who leaves is not waited for.
  box.save(plan(3, { to: ['sam', 'leo'], mode: 'now' }), movie, names)
  pump(people({ leo: { online: false } }), 120000)
  assert.equal(status(3), 'waiting')
  box.guestLeft('leo')
  assert.equal(status(3), 'received')
  run([])
})
test('a gift for the only guest never moves on to somebody else', (t) => {
  const { box, sent, run, status } = setup(t)
  const ana = { id: 'ana', online: true, ready: true }
  box.save(plan(1, { mode: 'schedule', at: 50 }), movie, ['sam'])
  // Prepared before anybody had joined.
  box.save(plan(2, { mode: 'schedule', at: 50 }), movie, [])
  assert.deepEqual(box.list()[0].to, ['sam'])
  box.save(plan(3, { mode: 'schedule', at: 20 }), movie, ['sam'])
  box.jump(30)
  box.guestLeft('sam')
  assert.deepEqual([status(1), status(2)], ['draft', 'draft'])
  assert.deepEqual([status(3), box.list()[2].to], ['skipped', undefined])
  box.advance(60)
  run([ana])
  assert.equal(sent.length, 0)
})
test('the guest learns nothing before the reveal', { timeout: 15000 }, async (t) => {
  const server = await serve(t, 4270),
    { url: room, pc } = server
  const call = (cookie, method, path, body, type = 'application/json') =>
    fetch(room + path, {
      method,
      headers: { origin: room, cookie, ...(body ? { 'Content-Type': type } : {}) },
      body: body && (type === 'application/json' ? JSON.stringify(body) : body),
    })
  const wait = until
  const [host, guest, other] = [
    await server.phone(),
    await server.guest('Sam'),
    await server.guest('Ana'),
  ].map((r) => r.cookie)
  const a = await server.connect(host),
    b = await server.connect(guest),
    c = await server.connect(other)
  const { id: photo } = await (await call(host, 'POST', '/api/photos', jpeg(), 'image/jpeg')).json()
  const file = { sample: 'c'.repeat(64), bytes: 1000, duration: 60 }
  for (const s of [a, b, c]) {
    s.emit('file', file)
    s.emit('ready', true)
  }
  await wait(() => a.last.state?.people.filter((p) => p.ready).length === 3)
  const to = a.last.state.people.find((p) => p.name === 'Sam').id
  const secret = plan('hidden', {
    to: [to],
    kind: 'photo',
    text: 'our first trip',
    photo,
    at: 40,
    mode: 'schedule',
  })
  assert.equal((await call(host, 'POST', '/api/surprises', secret)).status, 204)
  await wait(() => a.seen.some(([n, v]) => n === 'surprises' && v[0]?.status === 'scheduled'))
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
  const leaked = JSON.stringify(b.seen)
  for (const word of [secret.id, photo, 'first trip', 'surprise', 'scheduled'])
    assert.ok(!leaked.includes(word), word)

  a.emit('command', { action: 'play', rev: a.last.state.clock.rev, film: a.last.state.film.version })
  await wait(() => a.last.state.clock.started)
  a.emit('command', {
    action: 'seek',
    pos: 40,
    rev: a.last.state.clock.rev,
    film: a.last.state.film.version,
  })
  const [gift, ack] = await once(b, 'gift')
  assert.equal(gift.text, 'our first trip')
  assert.notEqual(gift.id, secret.id)
  ack()
  assert.equal((await call(guest, 'GET', '/api/photos/' + photo)).status, 200)
  await wait(() => a.seen.some(([n, v]) => n === 'gifts' && v.length === 1))
  assert.ok(!a.seen.some(([n]) => n === 'gift'))
  assert.ok(!b.seen.some(([n]) => n === 'surprises'))

  // Nobody else in the room hears about it, not even now.
  assert.ok(!JSON.stringify(c.seen).includes('first trip'))
  assert.equal((await call(other, 'GET', '/api/photos/' + photo)).status, 404)
  // Leaving takes the photo away as well.
  await pc.post(`/people/${to}/remove`)
  assert.equal((await call(guest, 'GET', '/api/photos/' + photo)).status, 404)
})
