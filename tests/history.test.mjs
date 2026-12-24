import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Room } from '../dist/server/timeline.js'
import { History } from '../dist/server/history.js'
import { position } from '../dist/shared/room.js'

const file = { sample: 'b'.repeat(64), bytes: 1000000, duration: 60 },
  film = { ...file, version: 'v', title: 'Quiet Harbour', source: 'pc' }
function pair() {
  const room = new Room()
  room.setFilm(film)
  for (const [id, seat] of [
    ['host', 'pc'],
    ['sam', 'guest'],
  ]) {
    room.add(id, id, seat).online = true
    room.setFile(id, file)
    room.find(id).ready = true
  }
  return room
}
const send = (room, id, action, now) =>
  room.command(id, { action, rev: room.state.clock.rev, film: 'v' }, now)
test('the place in a movie survives a restart and belongs to the movie', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'usflix-history-'))
  const path = join(dir, 'progress.sqlite')
  let store = new History(path)
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const first = pair()
  send(first, 'host', 'play', 0)
  send(first, 'sam', 'break', 16300)
  assert.ok(first.state.reason.includes('break'))
  store.save(first.state)
  store.close()
  store = new History(path)
  const { state } = pair()
  const second = pair()
  second.setFilm({ ...film, bytes: 456 })
  assert.equal(store.read(second.state), 0)
  assert.equal(store.read(state), 13.3)
  const [place] = store.places()
  assert.deepEqual([place.title, place.seconds, place.duration], ['Quiet Harbour', 13.3, 60])

  const third = pair()
  third.state.resume = 13.3
  assert.deepEqual(send(third, 'sam', 'resume', 100), { error: 'denied' })
  assert.deepEqual(send(third, 'host', 'resume', 100), { ok: true })
  assert.equal(position(third.state.clock, 2500), 13.3)
  assert.equal(position(third.state.clock, 4100), 14.3)
  // A finished movie has no place to return to.
  store.save(third.state, 65000)
  assert.deepEqual(store.places(), [])
})
test('starting over forgets the old place, and one or all can be erased', () => {
  const store = new History(':memory:')
  const room = pair(),
    s = room.state
  s.resume = 22
  send(room, 'host', 'play', 0)
  assert.equal(s.clock.pos, 0)
  store.save(s, 12500)
  assert.equal(store.read(s), 9.5)
  assert.equal(store.titleOf(file), s.film.title)
  store.remove(store.places()[0].id)
  assert.equal(store.read(s), 0)
  store.save(s, 12500)
  store.clear()
  assert.equal(store.read(s), 0)
  store.close()
})
test('places from an older version keep working', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'usflix-history-'))
  const path = join(dir, 'progress.sqlite')
  const old = new DatabaseSync(path)
  old.exec('CREATE TABLE progress (movie TEXT PRIMARY KEY, seconds REAL NOT NULL)')
  old.prepare('INSERT INTO progress VALUES (?, 21)').run(file.sample + '-' + file.bytes)
  old.close()
  const store = new History(path)
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  assert.equal(store.read(pair().state), 21)
  assert.deepEqual(store.places(), [])
  store.rename('Mina')
  assert.equal(store.name(), 'Mina')
})
