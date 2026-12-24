import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Share } from '../dist/server/share.js'
import { existsSync } from 'node:fs'
import { serve, until } from './server.mjs'

// Stands in for the helper program.
function setup() {
  const log = [],
    engine = {
      listen: (event, lost) => Object.assign(engine, { event, lost }),
      close: (peer) => log.push('close ' + peer),
      get: () => engine.helper,
      helper: {
        share: async (movie) => (log.push('share'), engine.bytes),
        unshare: async () => log.push('unshare'),
        limit: async (n) => log.push('limit ' + n),
        answer: async (peer) => ((engine.peer = peer), 'answer'),
      },
      bytes: 100,
    }
  let changes = 0
  const share = new Share(engine, () => changes++)
  return { share, engine, log, changes: () => changes }
}
const movie = { path: 'x', bytes: 100 }
const names = (id) => id

test('nothing is sent before the host allows it', async () => {
  const { share, log } = setup()
  assert.deepEqual(await share.connect('a', 'offer'), { error: 'off' })
  assert.deepEqual(log, [])
})
test('people take turns in the order they asked', async () => {
  const { share } = setup()
  share.tune(0, 1)
  const now = Date.now()
  share.start(movie)
  assert.equal(share.turn('a', now), 0)
  assert.equal(share.turn('b', now), 1)
  assert.equal(share.turn('c', now), 2)
  assert.deepEqual(await share.connect('b', 'offer'), { error: 'wait' })
  assert.deepEqual(await share.connect('a', 'offer'), { sdp: 'answer' })
  assert.equal(share.turn('b'), 1)
  share.leave('a')
  assert.equal(share.turn('b'), 0)
  assert.equal(share.turn('c'), 1)
  // Somebody whose page is gone does not block the others.
  assert.equal(share.turn('c', Date.now() + 20000), 0)
})
test('turning it off closes every connection', async () => {
  const { share, engine, log } = setup()
  share.start(movie)
  await share.connect('a', 'offer')
  share.report('a', 0.5)
  assert.equal(share.copies(names)[0].got, 0.5)
  share.stop()
  await new Promise(setImmediate)
  assert(log.includes('close ' + engine.peer))
  assert(log.includes('unshare'))
  assert.deepEqual(share.copies(names), [])
  assert.deepEqual(await share.connect('a', 'offer'), { error: 'off' })
})
test('an answer that comes after turning it off is not used', async () => {
  const { share, engine, log } = setup()
  let reply
  engine.helper.answer = (peer) => ((engine.peer = peer), new Promise((done) => (reply = done)))
  share.start(movie)
  const asked = share.connect('a', 'offer')
  while (!reply) await new Promise(setImmediate)
  share.stop()
  reply('answer')
  assert.deepEqual(await asked, { error: 'off' })
  assert(log.filter((l) => l === 'close ' + engine.peer).length >= 1)
})
test('a changed file and a stopped helper end the sending with a reason', async () => {
  const a = setup()
  a.engine.bytes = 99
  a.share.start(movie)
  await until(() => !a.share.on)
  assert.match(a.share.problem, /Choose it again/)
  assert.equal(a.changes(), 1)
  const b = setup()
  b.share.start(movie)
  b.engine.lost()
  assert.equal(b.share.on, false)
  assert.match(b.share.problem, /stopped/)
})

const clip = 'data/lab/fixtures/minute.mp4'
test(
  'only people in the room can ask, and only while the host allows it',
  { skip: !existsSync(clip) || !existsSync('dist/bin/usflix-helper.exe') },
  async (t) => {
    const s = await serve(t, 4440)
    const ask = async (path, cookie, body = {}, origin = s.url) =>
      fetch(s.url + '/api/movie/' + path, {
        method: 'POST',
        headers: { origin, 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: JSON.stringify(body),
      })
    assert.equal((await s.pc.post('/share', { on: true })).status, 409)
    await s.pc.post('/film/path', { path: clip })
    const { cookie } = await s.guest('Sam'),
      { cookie: other } = await s.guest('Ana')
    assert.equal((await ask('turn')).status, 401)
    assert.equal((await ask('turn', cookie)).status, 409)
    for (const body of [{ on: 1 }, { limit: 7 }, { limit: '5' }, { atOnce: 0 }, { atOnce: 8 }])
      assert.equal((await s.pc.post('/share', body)).status, 400)
    assert.equal((await s.pc.post('/share', { on: true, atOnce: 1 })).status, 204)
    assert.equal((await ask('turn', cookie, {}, 'https://evil.example')).status, 403)
    assert.deepEqual(await (await ask('turn', cookie)).json(), { place: 0 })
    assert.deepEqual(await (await ask('turn', other)).json(), { place: 1 })
    assert.equal((await ask('connect', cookie, {})).status, 400)
    assert.equal((await ask('connect', cookie, { sdp: 'x'.repeat(70000) })).status, 413)
    assert.equal((await ask('connect', cookie, { sdp: 'nonsense' })).status, 409)
    // Another movie needs a new decision.
    await s.pc.post('/film/path', { path: 'data/lab/fixtures/front.mp4' })
    const { share, settings } = await s.pc.room()
    assert.equal(share.on, false)
    assert.equal(settings.share, false)
    assert.equal((await ask('turn', cookie)).status, 409)
  },
)
