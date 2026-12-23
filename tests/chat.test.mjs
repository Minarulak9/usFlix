import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io } from 'socket.io-client'
import { Chat, bucket } from '../dist/server/chat.js'
import { Gifs } from '../dist/server/gifs.js'

const tiny = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
// Only the header matters to the server: a JPEG marker and a size.
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 16, 0, 32]),
  Buffer.alloc(20),
])
const uid = (n) => 'message-' + n
const folder = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'usflix-gifs-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('messages are bounded, trimmed, deduplicated and cleared', () => {
  const chat = new Chat((id) => id === 'cat')
  const first = chat.add('host', { id: uid(1), text: '  hi  ', role: 'guest', time: 1 }, 50)
  assert.deepEqual(first.message, { id: 'host-' + uid(1), role: 'host', time: 50, text: 'hi' })
  for (const bad of [
    null,
    'hi',
    { id: uid(2) },
    { id: uid(2), text: '   ' },
    { id: uid(2), text: 'x'.repeat(501) },
    { id: uid(2), text: 5 },
    { id: 'short', text: 'x' },
    { id: uid(2), gif: 'dog' },
  ])
    assert.equal(chat.add('host', bad), null)
  assert.equal(chat.add('guest', { id: uid(1), text: 'same id, other person' }).fresh, true)
  assert.equal(chat.add('guest', { id: uid(3), gif: 'cat' }).message.gif, 'cat')
  for (let i = 10; i < 530; i++) chat.add('guest', { id: uid(i), text: 'n' + i })
  assert.equal(chat.log.items.length, 500)
  // The first message left the visible history, but its retry is still recognized.
  assert.equal(chat.add('host', { id: uid(1), text: 'hi' }).fresh, false)
  assert.equal(chat.log.items.at(-1).text, 'n529')
  // Photos are checked, belong to the evening and disappear with it.
  const picture = chat.addPhoto(jpeg)
  assert.deepEqual([picture.w, picture.h], [32, 16])
  assert.equal(chat.addPhoto(tiny), null)
  assert.equal(chat.add('host', { id: uid(900), photo: 'unknown' }), null)
  assert.deepEqual(chat.add('host', { id: uid(901), photo: picture.id }).message.photo, picture)
  assert.equal(chat.photo(picture.id), jpeg)
  const { epoch } = chat.log
  chat.clear()
  assert.equal(chat.photo(picture.id), undefined)
  assert.equal(chat.log.items.length, 0)
  assert.notEqual(chat.log.epoch, epoch)
})
test('limits refill after their window', () => {
  const may = bucket(2, 100)
  assert.deepEqual([may(1000), may(1001), may(1002), may(1200)], [true, true, false, true])
})
test('GIF folder keeps valid files and explains the rest', async (t) => {
  const dir = folder(t)
  const wide = Buffer.from(tiny)
  wide.writeUInt16LE(5000, 6)
  writeFileSync(join(dir, '1 hug.gif'), tiny)
  writeFileSync(join(dir, 'fake.gif'), '<script>alert(1)</script>')
  writeFileSync(join(dir, 'wide.gif'), wide)
  writeFileSync(join(dir, 'huge.gif'), Buffer.concat([tiny, Buffer.alloc(5 * 1024 * 1024)]))
  writeFileSync(join(dir, 'notes.txt'), 'private')
  const gifs = new Gifs(dir)
  await Promise.all([gifs.scan(), gifs.scan()])
  assert.equal(gifs.ids.length, 1)
  assert.match(gifs.ids[0], /^[0-9a-f]{64}$/)
  assert.equal(gifs.skipped.length, 3)
  assert.deepEqual(await gifs.load(gifs.ids[0]), tiny)
  assert.equal(await gifs.load('../notes.txt'), null)
  rmSync(join(dir, '1 hug.gif'))
  await gifs.scan()
  assert.equal(gifs.ids.length, 0)
  const missing = new Gifs(join(dir, 'missing'))
  await missing.scan()
  assert.deepEqual(missing.ids, [])
})
test('two seats converse without touching playback', { timeout: 15000 }, async (t) => {
  const desk = 'http://127.0.0.1:4230',
    room = 'http://127.0.0.1:4231',
    dir = folder(t)
  writeFileSync(join(dir, 'hug.gif'), tiny)
  const child = spawn(process.execPath, ['dist/server/main.js'], {
    env: {
      ...process.env,
      DESK_PORT: '4230',
      ROOM_PORT: '4231',
      USFLIX_DB: ':memory:',
      USFLIX_KEY_FILE: join(dir, 'ngrok.key'),
      USFLIX_GIFS: dir,
      USFLIX_SURPRISES: dir,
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
  const action = (id) => fetch(desk + '/action/' + id, { method: 'POST', headers: { origin: desk } })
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
    s.live = []
    s.logs = []
    s.reactions = []
    s.on('message', (m) => s.live.push(m))
    s.on('messages', (l) => s.logs.push(l))
    s.on('reaction', (r) => s.reactions.push(r))
    s.on('state', (v) => (s.view = v))
    await once(s, 'messages')
    return s
  }
  const say = (s, draft) => s.timeout(2000).emitWithAck('chat', draft)
  const { host, guest } = await links()
  const cookies = [await sit(host), await sit(guest)]
  const a = await connect(cookies[0]),
    b = await connect(cookies[1])
  await say(a, null)
  const rev = a.view.clock.rev

  const sent = await say(a, { id: uid(1), text: 'I saved you a seat', role: 'guest' })
  assert.equal(sent.message.role, 'host')
  assert.deepEqual(await say(a, { id: uid(1), text: 'I saved you a seat' }), sent)
  assert.deepEqual(await say(b, { id: uid(2), text: 'x'.repeat(501) }), { error: 'invalid' })
  await say(b, { id: uid(3), text: 'Right next to you' })
  for (const s of [a, b])
    assert.deepEqual(
      s.live.map((m) => m.role + ': ' + m.text),
      ['host: I saved you a seat', 'guest: Right next to you'],
    )

  a.emit('react', '❤️')
  a.emit('react', '<b>')
  a.emit('react', { emoji: '❤️' })
  await say(a, null)
  await say(b, null)
  assert.deepEqual(b.reactions, [{ role: 'host', emoji: '❤️' }])
  assert.deepEqual(a.reactions, [])

  assert.equal((await fetch(room + '/api/gifs')).status, 401)
  const auth = { headers: { cookie: cookies[1] } }
  const [gif] = await (await fetch(room + '/api/gifs', auth)).json()
  assert.equal((await fetch(room + '/api/gifs/' + gif)).status, 404)
  assert.equal((await fetch(room + '/api/gifs/' + 'a'.repeat(64), auth)).status, 404)
  const image = await fetch(room + '/api/gifs/' + gif, auth)
  assert.equal(image.headers.get('content-type'), 'image/gif')
  assert.match(image.headers.get('cache-control'), /private, max-age/)
  assert.equal((await say(b, { id: uid(4), gif })).message.gif, gif)
  assert.deepEqual(await say(b, { id: uid(5), gif: 'a'.repeat(64) }), { error: 'invalid' })

  // A flood is refused while playback traffic from the same phone still gets through.
  for (let i = 0; i < 60; i++) a.emit('react', '😂')
  const flood = await Promise.all(
    Array.from({ length: 30 }, (_, i) => say(a, { id: uid('flood' + i), text: 'x' })),
  )
  assert.ok(flood.some((r) => r.error === 'busy'))
  assert.ok(b.reactions.length <= 21)
  assert.equal(typeof (await a.timeout(2000).emitWithAck('time')), 'number')
  assert.equal(a.view.clock.rev, rev)

  b.close()
  const again = await connect(cookies[1])
  assert.equal(again.logs[0].items[0].text, 'I saved you a seat')
  assert.equal(again.live.length, 0)
  const cleared = once(a, 'messages')
  await action('guest')
  const [log] = await cleared
  assert.deepEqual(log.items, [])
  assert.notEqual(log.epoch, again.logs[0].epoch)
  const fresh = await connect(await sit((await links()).guest))
  assert.deepEqual(fresh.logs[0].items, [])
  await say(fresh, { id: uid(9), text: 'last one' })
  await action('end')
  assert.deepEqual((await connect(await sit((await links()).host))).logs[0].items, [])
})
