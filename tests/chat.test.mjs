import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat, bucket } from '../dist/server/chat.js'
import { Gifs } from '../dist/server/gifs.js'
import { serve, until } from './server.mjs'

const tiny = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
// Only the header matters to the server: a JPEG marker and a size.
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 16, 0, 32]),
  Buffer.alloc(20),
])
const mina = { id: 'p1', name: 'Mina', host: true },
  sam = { id: 'p2', name: 'Sam', host: false }
const uid = (n) => 'message-' + n
const folder = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'usflix-gifs-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('messages are bounded, trimmed, deduplicated and cleared', () => {
  const chat = new Chat((id) => id === 'cat')
  const first = chat.add(mina, { id: uid(1), text: '  hi  ', by: sam, time: 1 }, 50)
  assert.deepEqual(first.message, { id: 'p1-' + uid(1), by: mina, time: 50, text: 'hi' })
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
    assert.equal(chat.add(mina, bad), null)
  assert.equal(chat.add(sam, { id: uid(1), text: 'same id, other person' }).fresh, true)
  assert.equal(chat.add(sam, { id: uid(3), gif: 'cat' }).message.gif, 'cat')
  for (let i = 10; i < 530; i++) chat.add(sam, { id: uid(i), text: 'n' + i })
  assert.equal(chat.log.items.length, 500)
  // The first message left the visible history, but its retry is still recognized.
  assert.equal(chat.add(mina, { id: uid(1), text: 'hi' }).fresh, false)
  assert.equal(chat.log.items.at(-1).text, 'n529')
  // Photos are checked, belong to the evening and disappear with it.
  const picture = chat.addPhoto(jpeg)
  assert.deepEqual([picture.w, picture.h], [32, 16])
  assert.equal(chat.addPhoto(tiny), null)
  assert.equal(chat.add(mina, { id: uid(900), photo: 'unknown' }), null)
  assert.deepEqual(chat.add(mina, { id: uid(901), photo: picture.id }).message.photo, picture)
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
test('a room converses without touching playback', { timeout: 15000 }, async (t) => {
  const dir = folder(t)
  writeFileSync(join(dir, 'hug.gif'), tiny)
  const server = await serve(t, 4230, { USFLIX_GIFS: dir }),
    { url: room, pc } = server
  async function connect(cookie) {
    const s = await server.connect(cookie)
    s.live = []
    s.reactions = []
    s.on('message', (m) => s.live.push(m))
    s.on('reaction', (r) => s.reactions.push(r))
    await until(() => s.last.state && s.last.messages && s.last.gifts)
    return s
  }
  const say = (s, draft) => s.timeout(2000).emitWithAck('chat', draft)
  const cookies = [(await server.phone()).cookie, (await server.guest('Sam')).cookie]
  const a = await connect(cookies[0]),
    b = await connect(cookies[1])
  await say(a, null)
  const rev = a.last.state.clock.rev

  const sent = await say(a, { id: uid(1), text: 'I saved you a seat', by: { name: 'Sam' } })
  assert.deepEqual([sent.message.by.name, sent.message.by.host], ['Host', true])
  assert.deepEqual(await say(a, { id: uid(1), text: 'I saved you a seat' }), sent)
  assert.deepEqual(await say(b, { id: uid(2), text: 'x'.repeat(501) }), { error: 'invalid' })
  await say(b, { id: uid(3), text: 'Right next to you' })
  // The receipt and the other phone's copy travel on different connections.
  await until(() => a.live.length > 1 && b.live.length > 1)
  for (const s of [a, b])
    assert.deepEqual(
      s.live.map((m) => m.by.name + ': ' + m.text),
      ['Host: I saved you a seat', 'Sam: Right next to you'],
    )

  a.emit('react', '❤️')
  a.emit('react', '<b>')
  a.emit('react', { emoji: '❤️' })
  await say(a, null)
  await say(b, null)
  assert.deepEqual(b.reactions, [{ by: sent.message.by, emoji: '❤️' }])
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
  assert.equal(a.last.state.clock.rev, rev)

  b.close()
  const again = await connect(cookies[1])
  assert.equal(again.last.messages.items[0].text, 'I saved you a seat')
  assert.equal(again.live.length, 0)
  // Somebody who joins later sees the conversation. Another room never does.
  const late = await connect((await server.guest('Ana')).cookie)
  assert.equal(late.last.messages.items.length, again.last.messages.items.length)
  const { epoch } = late.last.messages
  await pc.post('/action/end')
  const fresh = await connect((await server.phone()).cookie)
  assert.deepEqual(fresh.last.messages.items, [])
  assert.notEqual(fresh.last.messages.epoch, epoch)
})
