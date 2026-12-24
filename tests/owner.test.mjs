// The server as part of the Windows app, and what it brings from an older folder.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { History } from '../dist/server/history.js'
import { serve, until } from './server.mjs'
import { away } from './away.mjs'

const folder = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'usflix-owner-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}
function listen(child) {
  const news = []
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (line.startsWith('{')) news.push(JSON.parse(line))
  })
  const last = (ev) => news.findLast((n) => n.ev === ev)
  return { news, last, say: (wish) => child.stdin.write(wish + '\n') }
}
test('the tray can follow the room and ask for the link and the PIN', { timeout: 20000 }, async (t) => {
  const s = await away(t, 4600, { USFLIX_OWNER: '1' }),
    app = listen(s.child)
  assert.equal((await s.pc.room()).app, true)
  const sam = await s.guest('Sam'),
    phone = await s.socket(sam.cookie)
  await until(() => app.last('status')?.people === 1 && app.last('status').open)
  app.say('link')
  app.say('pin')
  app.say('nonsense')
  await until(() => app.last('pin'))
  const { invite, pin } = await s.pc.room()
  assert.deepEqual([app.last('link').text, app.last('pin').text], [invite.link, pin])
  // The app opens the browser, because a browser started by the server would end with it.
  await s.pc.post('/pc/open')
  await until(() => app.last('open'))
  assert.match(app.last('open').text, /^http:\/\/127\.0\.0\.1:4601\/#host-/)
  app.say('end')
  await until(() => phone.last.closed === 'ended' && !app.last('status').open)
  // Without an open room there is nothing to give away.
  app.say('pin')
  await until(() => app.last('pin').text === '')
  app.say('quit')
  assert.deepEqual(await once(s.child, 'exit'), [0, null])
})
test('the server never outlives the app', { timeout: 15000 }, async (t) => {
  const s = await serve(t, 4610, { USFLIX_OWNER: '1' })
  s.child.stdin.end()
  const [code] = await once(s.child, 'exit')
  assert.equal(code, 0)
})
test('without the app, nothing is said and an empty input changes nothing', async (t) => {
  const s = await serve(t, 4615)
  s.child.stdin.end()
  await new Promise((r) => setTimeout(r, 700))
  assert.equal(s.child.exitCode, null)
  assert.equal((await s.pc.room()).app, false)
})

const jpeg = Buffer.from([
  255, 216, 255, 224, 0, 4, 0, 0, 255, 192, 0, 11, 8, 0, 9, 0, 9, 1, 1, 17, 0, 255, 217,
])
const tiny = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
const photo = 'a'.repeat(64)
function older(dir) {
  mkdirSync(join(dir, 'data'), { recursive: true })
  mkdirSync(join(dir, 'media/gifs'), { recursive: true })
  mkdirSync(join(dir, 'media/surprises'), { recursive: true })
  const path = join(dir, 'data/playback.sqlite'),
    { db } = new History(path)
  db.exec(`INSERT INTO progress VALUES ('m1', 100, 'Quiet Harbour', 600, 50), ('m2', 5, 'Rain', 600, 60);
    INSERT INTO profile VALUES ('host', 'Rina');
    CREATE TABLE surprises (id TEXT PRIMARY KEY, kind TEXT NOT NULL, text TEXT NOT NULL, photo TEXT, at REAL, status TEXT NOT NULL);
    INSERT INTO surprises VALUES ('letter-old-1', 'letter', 'Dear you', NULL, 90, 'scheduled'),
      ('photo-old-1', 'photo', 'Us', '${photo}', NULL, 'draft'),
      ('photo-old-2', 'photo', 'Lost', '${'b'.repeat(64)}', NULL, 'draft'),
      ('letter-old-2', 'letter', 'Read', NULL, NULL, 'received')`)
  db.close()
  writeFileSync(join(dir, 'media/surprises', photo + '.jpg'), jpeg)
  writeFileSync(join(dir, 'media/gifs/hug.gif'), tiny)
  writeFileSync(join(dir, 'media/gifs/fake.gif'), 'no picture')
  writeFileSync(join(dir, 'data/ngrok.key'), 'test_only_old_key_0000000')
  return path
}
test('an older folder is brought over once, and stays as it is', { timeout: 20000 }, async (t) => {
  const home = folder(t),
    old = folder(t),
    source = older(old),
    before = readFileSync(source)
  const own = join(home, 'own', 'playback.sqlite')
  const s = await serve(t, 4620, {
    ...{ USFLIX_OWNER: '1', USFLIX_DB: own, USFLIX_HELPER: join(home, 'none.exe') },
    ...{ USFLIX_GIFS: join(home, 'own/gifs'), USFLIX_SURPRISES: join(home, 'own/photos') },
  })
  const bring = (path, key = false) => s.pc.post('/bring', { path, key })
  assert.deepEqual((await bring(join(home, 'nothing'))).body, { error: 'missing' })
  assert.equal((await bring('')).status, 400)
  const first = await bring('"' + old + '"', true)
  assert.deepEqual(first.body, { places: 2, surprises: 2, gifs: 1, key: true })
  const view = await s.pc.room()
  assert.deepEqual([view.hostName, view.key], ['Rina', true])
  assert.deepEqual(view.places.map((p) => p.title).sort(), ['Quiet Harbour', 'Rain'])
  assert.deepEqual(view.gifs, { ready: 1, skipped: [] })
  // Plans always arrive as drafts, so nothing opens by surprise.
  const host = await s.connect((await s.phone()).cookie)
  await until(() => host.last.surprises)
  assert.deepEqual(host.last.surprises.map((p) => [p.id, p.status, !!p.photo]).sort(), [
    ['letter-old-1', 'draft', false],
    ['photo-old-1', 'draft', true],
  ])
  assert.deepEqual((await bring(join(old, 'data'))).body, {
    places: 0,
    surprises: 0,
    gifs: 0,
    key: false,
  })
  assert.ok(readFileSync(source).equals(before))
  assert.deepEqual(readdirSync(join(old, 'data')).sort(), ['ngrok.key', 'playback.sqlite'])
  assert.equal(readdirSync(join(home, 'own/backups')).length, 2)
  assert.ok(!readdirSync(join(home, 'own')).some((n) => n.startsWith('bringing')))
})
test('a damaged older folder changes nothing', { timeout: 20000 }, async (t) => {
  const home = folder(t),
    old = folder(t),
    source = older(old)
  const s = await serve(t, 4630, {
    ...{ USFLIX_OWNER: '1', USFLIX_DB: join(home, 'own.sqlite') },
    ...{ USFLIX_GIFS: join(home, 'gifs'), USFLIX_SURPRISES: join(home, 'photos') },
  })
  // Fails in the middle, after the places and the first photo were already written.
  const db = new DatabaseSync(source)
  db.exec('DROP TABLE surprises; CREATE TABLE surprises (id, kind, text, photo, at, status)')
  db.exec(`INSERT INTO surprises VALUES ('p1', 'photo', 'Us', '${photo}', NULL, 'draft'),
    ('same', 'letter', 'x', NULL, NULL, 'draft'), ('same', 'letter', 'x', NULL, NULL, 'draft')`)
  db.close()
  assert.deepEqual((await s.pc.post('/bring', { path: old, key: true })).body, { error: 'failed' })
  const view = await s.pc.room()
  assert.deepEqual([view.places, view.key, view.hostName], [[], false, 'Host'])
  assert.throws(() => readFileSync(join(home, 'photos', photo + '.jpg')))
  writeFileSync(source, 'not a database at all, but long enough to look like some file')
  assert.deepEqual((await s.pc.post('/bring', { path: old, key: false })).body, { error: 'failed' })
})
