import test from 'node:test'
import assert from 'node:assert/strict'
import { Room } from '../dist/server/timeline.js'
import { rateFor, position, ready } from '../dist/shared/room.js'
const file = { sample: 'a'.repeat(64), bytes: 1000, duration: 120 }
function setup() {
  const r = new Room()
  for (const role of ['host', 'guest']) {
    r.setFile(role, file)
    Object.assign(r.state.seats[role], { online: true, ready: true })
  }
  return r
}
test('require two equal local copies', () => {
  const r = setup()
  assert.ok(ready(r.state))
  assert.equal(r.setFile('guest', { ...file, duration: NaN }), false)
  r.setFile('guest', { ...file, sample: 'b'.repeat(64) })
  r.state.seats.guest.ready = true
  assert.ok(!ready(r.state))
  assert.ok(!r.command('host', { action: 'play', rev: r.state.clock.rev }))
})
test('host starts, both control, countdown and duplicate commands respect shared state', () => {
  const r = setup(),
    c = r.state.clock,
    start = { action: 'play', rev: c.rev }
  assert.ok(!r.command('guest', start, 100))
  assert.ok(r.command('host', start, 100))
  assert.equal(position(c, 1050), 0)
  assert.equal(position(c, 5100), 2)
  assert.ok(!r.command('host', start, 5300))
  assert.ok(r.command('guest', { action: 'pause', rev: c.rev }, 6100))
  assert.equal(position(c, 20000), 3)
  assert.ok(r.command('guest', { action: 'play', rev: c.rev }, 7000))
  assert.equal(position(c, 8350), 4)
  assert.ok(r.command('host', { action: 'seek', rev: c.rev, pos: 150 }, 8700))
  assert.equal(c.pos, 120)
  assert.equal(c.playing, false)
})
test('discard malformed seeks and reset timeline for another movie', () => {
  const r = setup(),
    c = r.state.clock
  r.command('host', { action: 'play', rev: c.rev }, 100)
  assert.ok(!r.command('guest', { action: 'seek', rev: c.rev, pos: Infinity }))
  r.setFile('guest', null)
  assert.equal(c.pos, 0)
  assert.ok(!c.started && !c.playing)
})
test('small clock errors are ignored and larger errors nudge toward target', () => {
  assert.equal(rateFor(-0.05), 1)
  assert.equal(rateFor(0.2), 1.03)
  assert.equal(rateFor(-0.2), 0.97)
})
