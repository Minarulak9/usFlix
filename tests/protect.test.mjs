// What keeps a room safe, small and running when something goes wrong.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { Allowance, Pace } from '../dist/server/access.js'
import { healthOf } from '../dist/server/diagnostics.js'
import { disk, History } from '../dist/server/history.js'
import { callUpload, Share } from '../dist/server/share.js'
import { Room } from '../dist/server/timeline.js'
import { Traffic } from '../dist/server/traffic.js'
import { away, remote } from './away.mjs'
import { serve, until } from './server.mjs'

const film = { sample: 'd'.repeat(64), bytes: 5000, duration: 600 }
const tidy = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'usflix-protect-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}

test('one address cannot ask without end, and nobody else notices', () => {
  const pace = new Pace(3, 1000)
  assert.deepEqual(
    [1, 2, 3, 4].map(() => pace.ok('a', 0)),
    [true, true, true, false],
  )
  assert.equal(pace.ok('b', 0), true)
  assert.equal(pace.ok('a', 1000), true)
  const full = new Pace(3, 1000)
  for (let i = 0; i < 5000; i++) full.ok('x' + i, 0)
  assert.equal(full.ok('new', 1), false)
  assert.equal(full.ok('new', 1000), true)
  const bytes = new Allowance(10, 1000)
  assert.deepEqual([bytes.take(6, 5000), bytes.take(6, 5001), bytes.take(4, 5002)], [true, false, true])
  assert.equal(bytes.take(6, 6000), true)
})
test('the month is remembered, starts again, and warns in time', () => {
  const { db } = new History(':memory:'),
    december = Date.UTC(2026, 11, 31, 23, 59),
    january = december + 120000
  const a = new Traffic(db, december)
  a.add(740e6, 10)
  assert.equal(a.view(december).level, '')
  a.add(20e6)
  assert.equal(a.view(december).level, 'near')
  a.save()
  // After a restart.
  const b = new Traffic(db, december)
  assert.deepEqual([b.view(december).bytes, b.view(december).requests], [760e6, 10])
  b.add(0, 18000)
  assert.equal(b.view(december).level, 'high')
  b.add(300e6)
  assert.equal(b.view(december).level, 'over')
  assert.equal(b.view(january).bytes, 0)
  // A bigger plan has no request limit of its own, and zero never warns.
  b.add(1.2e9, 50000)
  b.tune(5)
  assert.equal(b.view(january).level, '')
  b.tune(0)
  assert.equal(b.view(january).level, '')
  assert.equal(new Traffic(db, january).budget, 0)
})
test('voices get their part of the upload before the movie', async () => {
  const limits = []
  const helper = { share: async () => 100, unshare: async () => {}, limit: async (n) => limits.push(n) }
  helper.answer = async (peer) => ((helper.peer = peer), 'answer')
  const engine = { listen: (event) => (engine.event = event), close() {}, get: () => helper, helper }
  const share = new Share(engine, () => {}),
    settle = () => new Promise((r) => setTimeout(r, 5)),
    person = (camera) => ({ id: 'x', mic: true, camera })
  assert.equal(callUpload([person(true)]), 0)
  const four = callUpload([1, 2, 3, 4].map(() => person(true)))
  assert.ok(four > 5 && four < 6)
  share.tune(10, 2)
  share.start({ path: 'x', bytes: 100 })
  share.reserve(four)
  await settle()
  assert.equal(limits.at(-1), Math.round(((10 - four) * 1e6) / 8))
  // Never less than a quarter, or the download would stop.
  share.tune(5, 2)
  await settle()
  assert.equal(limits.at(-1), Math.round(1.25e6 / 8))
  share.reserve(0)
  await settle()
  assert.equal(limits.at(-1), 5e6 / 8)
  // Without a limit, the speed seen so far decides. Before that there is nothing to go by.
  share.tune(0, 2)
  share.reserve(1)
  await settle()
  assert.equal(limits.at(-1), 0)
  share.reserve(0)
  await share.connect('a', 'offer')
  engine.event({ ev: 'progress', peer: helper.peer, sent: 5e6 })
  share.reserve(1)
  await settle()
  assert.ok(limits.at(-1) > 0)
})
test('a full disk does not end the movie', () => {
  const history = new History(':memory:'),
    room = new Room(),
    seen = []
  const before = disk.changed
  disk.changed = (failing) => seen.push(failing)
  try {
    room.setFilm({ ...film, version: 'v', title: 'x', source: 'pc' })
    Object.assign(room.state.clock, { started: true, pos: 50 })
    history.db.exec('PRAGMA query_only = 1')
    history.save(room.state)
    history.save(room.state)
    history.db.exec('PRAGMA query_only = 0')
    history.save(room.state)
    assert.deepEqual(seen, [true, false])
    assert.equal(history.read(room.state), 50)
  } finally {
    disk.changed = before
  }
})
test('after sleeping, the movie is where people last saw it', () => {
  const room = new Room()
  assert.equal(room.slept(0), false)
  room.setFilm({ ...film, version: 'v', title: 'x', source: 'pc' })
  Object.assign(room.state.clock, { started: true, playing: true, at: 1000, pos: 10 })
  assert.equal(room.slept(6000), true)
  const { playing, pos } = room.state.clock
  assert.deepEqual([playing, pos], [false, 15])
  assert.match(room.state.reason, /asleep/)
})
test(
  'a PC that wakes up stops the movie for everybody',
  // Windows has no signal that freezes a program.
  { skip: process.platform === 'win32', timeout: 40000 },
  async (t) => {
    const s = await serve(t, 4520),
      host = await s.connect((await s.phone()).cookie)
    host.emit('file', film)
    host.emit('ready', true)
    await until(() => host.last.state?.people[0].ready)
    const { clock } = await s.pc.room()
    await s.pc.post('/command', { action: 'play', rev: clock.rev })
    await new Promise((r) => setTimeout(r, 4000))
    s.child.kill('SIGSTOP')
    await new Promise((r) => setTimeout(r, 9500))
    s.child.kill('SIGCONT')
    const after = await until(async () => {
      const v = await s.pc.room()
      return !v.clock.playing && v
    })
    assert.ok(after.clock.pos < 3, 'moved on to ' + after.clock.pos)
    // Losing the phone may have paused it first. Either way nobody has to search for the place.
    const { events } = await (await fetch(s.pc.url + '/diagnostics')).json()
    assert.ok(events.some((e) => e.what === 'pc was asleep'))
  },
)
test('an installed copy accepts no other program', async (t) => {
  const dir = tidy(t)
  mkdirSync(join(dir, 'dist/server'), { recursive: true })
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
  copyFileSync('dist/server/setup.js', join(dir, 'dist/server/setup.js'))
  const load = (n) => import(pathToFileURL(join(dir, 'dist/server/setup.js')).href + '?' + n)
  process.env.USFLIX_CHECK = 'http://evil.example'
  t.after(() => delete process.env.USFLIX_CHECK)
  assert.equal((await load(1)).stand('USFLIX_CHECK'), 'http://evil.example')
  writeFileSync(join(dir, 'installed.json'), '{}')
  assert.equal((await load(2)).stand('USFLIX_CHECK'), undefined)
})
test('numbers from a device are only numbers', () => {
  assert.equal(healthOf('x'), null)
  assert.deepEqual(healthOf({ drift: 'a', ahead: Infinity, delay: 1e9, dropped: -5, name: 'Sam' }), {
    ...{ drift: 0, ahead: 0, delay: 60000, dropped: -5, late: 0, jumps: 0 },
  })
})

test('pages are small, kept by phones, and say who may talk to them', { timeout: 20000 }, async (t) => {
  const s = await away(t, 4530)
  const page = await s.ask('/')
  assert.equal(page.headers['cache-control'], 'no-store')
  const rules = page.headers['content-security-policy']
  assert.ok(rules.includes("connect-src 'self' wss://" + remote.slice(8)), rules)
  assert.ok(!/wss?:(?!\/\/)/.test(rules), rules)
  assert.ok(!rules.includes('127.0.0.1'))
  const script = page.bytes.toString().match(/\/assets\/[^"]+\.js/)[0]
  const get = (accept) => s.ask(script, { headers: { 'accept-encoding': accept } })
  const [plain, br, gzip] = [await get('identity'), await get('gzip, deflate, br'), await get('gzip')]
  assert.match(br.headers['cache-control'], /immutable/)
  assert.equal(br.headers['set-cookie'], undefined)
  assert.equal(br.headers.vary, 'Accept-Encoding')
  assert.ok(brotliDecompressSync(br.bytes).equals(plain.bytes))
  assert.ok(gunzipSync(gzip.bytes).equals(plain.bytes))
  assert.ok(br.bytes.length < plain.bytes.length / 2)
  for (const path of ['/assets/../../server/main.js', '/..%2f..%2fpackage.json', '/assets', '/.env'])
    assert.equal((await s.ask(path)).status, 404, path)
  // The dashboard counts all of it, in both directions.
  const { traffic } = await s.pc.room()
  assert.ok(traffic.bytes > plain.bytes.length + br.bytes.length + gzip.bytes.length)
  assert.ok(traffic.requests >= 8, String(traffic.requests))
  // Pages on this PC are free.
  await fetch(s.url + script)
  assert.equal((await s.pc.room()).traffic.requests, traffic.requests)
  assert.equal((await s.pc.post('/traffic', { budget: 3 })).status, 400)
  assert.equal((await s.pc.post('/traffic', { budget: 20 })).status, 204)
  assert.equal((await s.pc.room()).traffic.budget, 20)
  // Nobody can use up the month by asking again and again.
  const many = await Promise.all(Array.from({ length: 320 }, () => s.ask('/', { from: '6.6.6.6' })))
  assert.ok(many.some((r) => r.status === 429))
  assert.equal((await s.ask('/', { from: '5.5.5.5' })).status, 200)
})
test('nothing from one room works in the next one', { timeout: 25000 }, async (t) => {
  const s = await away(t, 4540)
  const sam = await s.guest('Sam'),
    a = await s.socket(sam.cookie)
  const send = (path, type, body) =>
    s.ask(path, { method: 'POST', cookie: sam.cookie, body, headers: { 'content-type': type } })
  const jpeg = Buffer.from([
    ...[255, 216, 255, 224, 0, 4, 0, 0, 255, 192, 0, 11, 8, 0, 9, 0, 9, 1, 1, 17, 0, 255, 217],
  ])
  const picture = JSON.parse((await send('/api/pictures', 'image/jpeg', jpeg)).bytes)
  assert.equal((await s.ask('/api/pictures/' + picture.id, { cookie: sam.cookie })).status, 200)
  a.emit('chat', { id: 'message-1', text: 'only for this room' })
  await until(() => a.last.message)
  const old = await s.pc.room()
  await s.pc.post('/action/end')
  await until(() => a.last.closed === 'ended')
  await s.open()
  const ana = await s.guest('Ana'),
    b = await s.socket(ana.cookie)
  await until(() => b.last.state && b.last.messages)
  assert.deepEqual(b.last.messages.items, [])
  assert.equal((await s.ask('/api/pictures/' + picture.id, { cookie: ana.cookie })).status, 404)
  assert.equal(JSON.parse((await s.ask('/api/me', { cookie: sam.cookie })).bytes).status, 'none')
  for (const path of ['/api/movie/turn', '/api/movie/connect', '/api/call/connect', '/api/pictures'])
    assert.equal((await send(path, 'application/json', '{"sdp":"x"}')).status, 401, path)
  await assert.rejects(s.socket(sam.cookie))
  const body = JSON.stringify({
    protocol: 3,
    invite: old.invite.link.split('#')[1],
    pin: old.pin,
    name: 'X',
  })
  assert.equal((await s.ask('/api/join', { method: 'POST', body })).status, 403)
})
test('strange messages never stop the room', { timeout: 30000 }, async (t) => {
  const s = await serve(t, 4550),
    { cookie } = await s.guest('Sam')
  let c = await s.connect(cookie)
  const events = [
    ...['time', 'chat', 'react', 'checking', 'file', 'fetching', 'call', 'hangup', 'got', 'health'],
    ...['ready', 'away', 'stall', 'remote', 'command', '__proto__', 'constructor'],
  ]
  const deep = {}
  let at = deep
  for (let i = 0; i < 200; i++) at = at.x = {}
  const strange = [
    ...[undefined, null, 0, -1, 1e308, '', 'x'.repeat(3000), true, [], [[]], {}, deep],
    ...[
      { id: {}, text: [] },
      { id: 'message-1', text: { length: 1 } },
      { action: 'seek', pos: 'x' },
    ],
    ...[{ mic: 'yes' }, { sample: 'd'.repeat(64), bytes: -1, duration: null }, { toString: 1 }],
    JSON.parse('{"__proto__":{"seat":"pc"},"seat":"pc"}'),
  ]
  for (const event of events)
    for (const value of strange) {
      c.emit(event, value)
      c.emit(event, value, () => {})
    }
  // The limit for each person drops most of them, so every event also gets a fresh connection.
  for (const event of events) {
    c.close()
    await until(async () => !(await s.pc.room()).people[0].online)
    c = await s.connect(cookie)
    for (const value of strange) c.emit(event, value, () => {})
    c.emit(event)
    await new Promise((r) => setTimeout(r, 30))
  }
  assert.equal(s.child.exitCode, null)
  const [sam] = (await s.pc.room()).people
  assert.deepEqual([sam.name, sam.seat], ['Sam', 'guest'])
})
test('the report tells nothing private', { timeout: 20000 }, async (t) => {
  const s = await away(t, 4560),
    movie = join(tidy(t), 'Private Movie.mp4')
  writeFileSync(movie, Buffer.alloc(300000, 7))
  await s.pc.post('/name', { name: 'Hostname' })
  await s.pc.post('/film/path', { path: movie })
  await s.pc.post('/film/title', { title: 'Secret Title' })
  const sam = await s.guest('Samantha'),
    c = await s.socket(sam.cookie)
  c.emit('chat', { id: 'message-1', text: 'whispered words' })
  c.emit('health', { drift: 0.02, ahead: 12, delay: 40, dropped: 1, note: 'whispered words' })
  await until(
    async () => (await (await fetch(s.pc.url + '/diagnostics')).json()).people[0]?.delay === 40,
  )
  // Only the movie may be used by the room page, which has another port.
  const { url } = (await s.pc.room()).film,
    policy = async (path) => (await fetch(s.pc.url + path)).headers.get('cross-origin-resource-policy')
  assert.deepEqual([await policy(url), await policy('/room')], ['cross-origin', 'same-origin'])
  const text = await (await fetch(s.pc.url + '/diagnostics')).text(),
    { invite, pin } = await s.pc.room()
  for (const secret of [
    ...['Samantha', 'Hostname', 'Secret Title', 'Private Movie', 'whispered', 'movie-night-test'],
    ...['test_only', '7.7.7.7', movie, tmpdir(), sam.id, sam.cookie, invite.link.split('#')[1]],
    ...['"' + pin + '"', 'd'.repeat(20)],
  ])
    assert.ok(!text.includes(secret), secret)
  assert.match(text, /device connected/)
  // Another website open on this PC cannot read it.
  const headers = { 'sec-fetch-site': 'cross-site' }
  assert.equal((await fetch(s.pc.url + '/diagnostics', { headers })).status, 403)
  assert.equal((await s.ask('/diagnostics')).status, 404)
})
