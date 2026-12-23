import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Room } from '../dist/server/timeline.js'
import { History } from '../dist/server/history.js'
import { position } from '../dist/shared/room.js'

const file = { sample: 'b'.repeat(64), bytes: 1000000, duration: 60 }
function pair() {
  const room = new Room()
  for (const role of ['host', 'guest']) {
    room.setFile(role, file)
    Object.assign(room.state.seats[role], { online: true, ready: true })
  }
  return room
}
test('resume is private to matching copies and persists through a new database connection', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'usflix-history-'))
  const path = join(dir, 'progress.sqlite')
  let store = new History(path)
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const first = pair()
  first.command('host', { action: 'play', rev: first.state.clock.rev }, 0)
  first.command('guest', { action: 'break', rev: first.state.clock.rev }, 16300)
  assert.ok(first.state.reason.includes('break'))
  store.save(first.state)
  store.close()
  store = new History(path)
  const second = pair()
  second.setFile('guest', { ...file, bytes: 456 })
  assert.equal(store.read(second.state), 0)
  second.setFile('guest', file)
  second.state.seats.guest.ready = true
  const state = second.state
  state.resume = store.read(state)
  assert.equal(state.resume, 13.3)
  const cmd = { action: 'resume', rev: state.clock.rev }
  assert.equal(second.command('guest', cmd, 100), false)
  assert.equal(second.command('host', cmd, 100), true)
  assert.equal(position(state.clock, 2500), 13.3)
  assert.equal(position(state.clock, 4100), 14.3)
  store.save(state, 65000)
  assert.equal(store.read(state), 0)
})
test('choosing a fresh start clears the old position and history can be erased', () => {
  const store = new History(':memory:')
  const room = pair(),
    s = room.state
  s.resume = 22
  room.command('host', { action: 'play', rev: s.clock.rev }, 0)
  assert.equal(s.clock.pos, 0)
  store.save(s, 12500)
  assert.equal(store.read(s), 9.5)
  store.clear()
  assert.equal(store.read(s), 0)
  store.close()
})
