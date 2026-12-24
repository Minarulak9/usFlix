import test from 'node:test'
import assert from 'node:assert/strict'
import { Room } from '../dist/server/timeline.js'
import { active, mayControl, position, rateFor, watching } from '../dist/shared/room.js'

const file = { sample: 'a'.repeat(64), bytes: 1000, duration: 120 },
  other = { ...file, sample: 'b'.repeat(64) },
  film = { ...file, version: 'v1', title: 'Film', source: 'pc' }
// A room with the host on the PC and some guests, everybody ready.
function setup(guests = ['sam'], seat = 'pc') {
  const r = new Room()
  r.setFilm(film)
  for (const id of ['host', ...guests]) {
    r.add(id, id, id === 'host' ? seat : 'guest')
    join(r, id)
  }
  const send = (id, action, now, more = {}) =>
    r.command(id, { action, rev: r.state.clock.rev, film: r.state.film?.version, ...more }, now)
  return { r, c: r.state.clock, s: r.state, send }
}
function join(r, id, copy = file) {
  r.find(id).online = true
  r.setFile(id, copy)
  r.find(id).ready = true
}
const ok = { ok: true }

test('the host starts, everybody controls, and repeated or late commands change nothing', () => {
  const { r, c, send } = setup()
  const start = { action: 'play', rev: c.rev, film: 'v1' }
  assert.deepEqual(r.command('sam', start, 100), { error: 'denied' })
  assert.deepEqual(r.command('host', start, 100), ok)
  assert.equal(position(c, 1050), 0)
  assert.equal(position(c, 5100), 2)
  assert.deepEqual(r.command('host', start, 5300), { error: 'stale' })
  assert.deepEqual(send('sam', 'pause', 6100), ok)
  assert.equal(position(c, 20000), 3)
  assert.deepEqual(send('sam', 'play', 7000), ok)
  assert.equal(position(c, 8350), 4)
  assert.deepEqual(send('host', 'seek', 8700, { pos: 150 }), ok)
  assert.equal(c.pos, 120)
  assert.equal(c.playing, false)
})
test('commands for another movie, strangers and nonsense are refused', () => {
  const { r, c, send } = setup()
  send('host', 'play', 0)
  assert.deepEqual(send('host', 'pause', 100, { film: 'v0' }), { error: 'stale' })
  assert.deepEqual(send('nobody', 'pause', 100), { error: 'denied' })
  for (const pos of [Infinity, NaN, '5', undefined])
    assert.deepEqual(send('host', 'seek', 100, { pos }), { error: 'invalid' })
  for (const speed of [0, 3, '1', undefined])
    assert.deepEqual(send('host', 'speed', 100, { speed }), { error: 'invalid' })
  for (const cmd of [null, 'play', undefined])
    assert.deepEqual(r.command('host', cmd), { error: 'invalid' })
  assert.deepEqual(send('host', 'explode', 100), { error: 'invalid' })
  assert.ok(c.playing)
})
test('starting without somebody has to be intended, and they join later', () => {
  const { r, s, send } = setup(['sam', 'ana'])
  r.find('ana').ready = false
  assert.deepEqual(send('host', 'play', 0), { error: 'waiting' })
  assert.deepEqual(send('host', 'play', 0, { partial: true }), ok)
  assert.equal(watching(s).length, 2)
  const before = { ...s.clock }
  r.change('ana', (p) => (p.ready = true), 9000)
  assert.equal(watching(s).length, 3)
  assert.deepEqual(s.clock, before)
})
test('a wrong or missing file on one device leaves everybody else alone', () => {
  const { r, c, s, send } = setup(['sam', 'ana'])
  send('host', 'play', 0)
  const rev = c.rev
  r.setFile('ana', other, 8000)
  assert.ok(!active(s, r.find('ana')))
  assert.equal(r.setFile('ana', { ...file, duration: NaN }), false)
  r.setFile('ana', null, 8100)
  assert.ok(c.playing && c.started)
  assert.equal(c.rev, rev)
  // Somebody without the movie cannot stop those who are watching it.
  assert.deepEqual(send('ana', 'pause', 8200), { error: 'denied' })
})
test('two people wait for each other, a bigger group goes on', () => {
  const two = setup(['sam'])
  two.send('host', 'play', 0)
  two.r.change('sam', (p) => (p.away = true), 13000)
  assert.equal(two.c.playing, false)
  assert.equal(two.c.pos, 10)
  assert.match(two.s.reason, /sam is away/)
  two.r.change('sam', (p) => (p.away = false), 14000)
  assert.equal(two.c.playing, false)
  assert.match(two.s.reason, /sam is back/)

  const three = setup(['sam', 'ana'])
  three.send('host', 'play', 0)
  three.r.remove('sam', 13000)
  assert.ok(three.c.playing)
  three.r.remove('ana', 14000)
  assert.equal(three.c.playing, false)
})
test('a remote control never holds up the start and needs no movie', () => {
  const { r, s, send } = setup(['sam'])
  const phone = r.add('phone', 'host', 'phone', true)
  phone.online = true
  assert.equal(r.setFile('phone', file), false)
  assert.ok(mayControl(s, phone))
  assert.deepEqual(send('phone', 'play', 0), ok)
  assert.equal(watching(s).length, 2)
  // The dashboard itself controls without being a person in the room.
  assert.deepEqual(send(null, 'pause', 5000), ok)
})
test('the host can keep the controls', () => {
  const { s, send } = setup()
  send('host', 'play', 0)
  s.settings.control = 'host'
  for (const action of ['pause', 'break', 'listen'])
    assert.deepEqual(send('sam', action, 5000), { error: 'denied' })
  assert.deepEqual(send('sam', 'seek', 5000, { pos: 3 }), { error: 'denied' })
  assert.deepEqual(send('host', 'pause', 5000), ok)
})
test('buffering holds everybody and goes on by itself', () => {
  const { r, c, s, send } = setup(['sam', 'ana'])
  send('host', 'play', 0)
  assert.equal(r.stall('sam', true, 1000), false, 'not during the countdown')
  assert.ok(r.stall('sam', true, 13000))
  assert.deepEqual([c.playing, c.pos], [false, 10])
  assert.match(s.reason, /sam/)
  assert.ok(r.stall('ana', true, 13500))
  assert.ok(r.stall('sam', false, 14000))
  assert.equal(c.playing, false)
  assert.ok(r.stall('ana', false, 15000))
  assert.ok(c.playing)
  assert.equal(position(c, 16350), 11)
})
test('a jump while the movie waits for somebody goes on from the new place', () => {
  const { r, c, s, send } = setup(['sam'])
  send('host', 'play', 0)
  assert.ok(r.stall('sam', true, 13000))
  assert.deepEqual(send('host', 'seek', 14000, { pos: 60 }), ok)
  assert.ok(c.playing)
  assert.equal(s.reason, '')
  assert.equal(position(c, 15350), 61)
  // Still dry at the new place, so everybody waits once more.
  assert.ok(r.stall('sam', true, 16000))
  assert.equal(c.playing, false)
  // A pause stays a pause.
  r.stall('sam', false, 17000)
  send('host', 'pause', 18000)
  send('host', 'seek', 19000, { pos: 5 })
  assert.equal(c.playing, false)
})
test('one slow device cannot hold everybody up for long', () => {
  const { r, c, send } = setup(['sam', 'ana'])
  send('host', 'play', 0)
  r.stall('sam', true, 13000)
  assert.equal(r.tick(20000), false)
  assert.ok(r.tick(28500))
  assert.ok(c.playing)
  assert.equal(r.stall('sam', true, 30000), false)
  r.stall('sam', false, 31000)
  assert.ok(r.stall('sam', true, 40000))
  // Somebody pressing pause meanwhile wins over the automatic continuation.
  send('host', 'pause', 41000)
  r.stall('sam', false, 42000)
  assert.equal(c.playing, false)
})
test('somebody who leaves while buffering frees the others', () => {
  const { r, c, send } = setup(['sam', 'ana'])
  send('host', 'play', 0)
  r.stall('sam', true, 13000)
  r.remove('sam', 14000)
  assert.ok(c.playing)
})
test('speed changes keep the position and the countdown', () => {
  const { c, send } = setup()
  send('host', 'play', 0)
  send('host', 'speed', 1000, { speed: 2 })
  assert.equal(position(c, 3000), 0)
  assert.equal(position(c, 8000), 10)
  send('sam', 'speed', 8000, { speed: 0.75 })
  assert.equal(position(c, 12000), 13)
})
test('a new movie starts over, another title or the same file does not', () => {
  const { r, c, s, send } = setup()
  send('host', 'play', 0)
  r.setFilm({ ...film, version: 'v2', title: 'Same file again' })
  assert.ok(c.started && r.find('sam').ready)
  r.setFilm({ ...film, ...other, version: 'v3' })
  assert.deepEqual([c.started, c.playing, c.pos, c.speed], [false, false, 0, 1])
  assert.deepEqual(
    s.people.map((p) => p.ready),
    [false, false],
  )
  assert.deepEqual(send('host', 'play', 0), { error: 'unready' })
})
test('without a movie from the PC the host’s own device decides', () => {
  const r = new Room()
  r.add('sam', 'Sam', 'guest')
  r.add('host', 'Host', 'phone')
  join(r, 'sam')
  assert.equal(r.state.film, null)
  join(r, 'host')
  assert.equal(r.state.film.source, 'device')
  assert.equal(watching(r.state).length, 2)
  // A movie from the PC is not replaced by a phone.
  r.setFilm(film)
  r.setFile('host', other)
  assert.equal(r.state.film.sample, file.sample)
})
test('the movie stops at its end and play begins again', () => {
  const { r, c, s, send } = setup()
  send('host', 'play', 0)
  assert.equal(r.tick(100000), false)
  assert.ok(r.tick(124000))
  assert.deepEqual([c.playing, c.pos, s.reason], [false, 120, 'Movie finished'])
  send('sam', 'play', 130000)
  assert.equal(position(c, 131350), 1)
})
test('small clock errors are ignored and larger ones nudge toward the shared speed', () => {
  assert.equal(rateFor(-0.05), 1)
  assert.equal(rateFor(0.2), 1.03)
  assert.equal(rateFor(-0.2), 0.97)
  assert.equal(rateFor(0.05, 1.5), 1.5)
  assert.equal(rateFor(0.2, 2), 2.06)
})
