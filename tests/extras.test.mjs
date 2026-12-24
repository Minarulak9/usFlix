import test from 'node:test'
import assert from 'node:assert/strict'
import { Extras } from '../dist/server/extras.js'
import { serve, until } from './server.mjs'

test('extras stop before they use up the monthly data', () => {
  let stopped = 0
  const box = new Extras(() => stopped++),
    MB = 1048576
  box.count(199 * MB)
  assert.deepEqual([box.on, stopped], [true, 0])
  box.count(MB)
  box.count(MB)
  assert.deepEqual([box.on, box.full, stopped], [false, true, 1])
  // The host can go on, with the same amount again.
  box.turn(true)
  box.count(198 * MB)
  assert.deepEqual([box.on, box.full], [true, false])
  box.count(3 * MB)
  assert.deepEqual([box.on, stopped], [false, 2])
})
test('the host can turn extras off, and words still arrive', { timeout: 20000 }, async (t) => {
  const server = await serve(t, 4276),
    { url, pc } = server
  const sam = await server.guest('Sam'),
    ana = await server.guest('Ana')
  const a = await server.connect(sam.cookie),
    b = await server.connect(ana.cookie)
  const send = (path, body, type, cookie = sam.cookie) =>
    fetch(url + path, { method: 'POST', headers: { origin: url, cookie, 'Content-Type': type }, body })
  const wav = Buffer.alloc(44 + 32000)
  wav.write('RIFF', 0)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(16000, 24)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(32000, 40)
  const note = (cookie) => send('/api/notes', wav, 'audio/wav', cookie)
  assert.equal((await note()).status, 200)
  await until(() => b.last.notes?.length === 1)
  // A page on this PC costs no ngrok data.
  assert.deepEqual((await pc.room()).extras, { used: 0, full: false })

  await pc.post('/settings', { extras: false })
  await until(() => a.last.state.settings.extras === false)
  assert.equal((await note()).status, 409)
  assert.equal((await send('/api/pictures', Buffer.from('x'), 'image/jpeg')).status, 409)
  // What is already in the chat stays there.
  const { id } = b.last.notes[0]
  assert.equal((await fetch(url + '/api/notes/' + id, { headers: { cookie: ana.cookie } })).status, 200)
  a.emit('chat', { id: 'message-1', text: 'still here' })
  await until(() => b.last.message?.text === 'still here')

  await pc.post('/settings', { extras: true })
  assert.equal((await note()).status, 200)
  // One person cannot flood the room, and does not slow down the others.
  const many = await Promise.all(Array.from({ length: 25 }, () => note().then((r) => r.status)))
  assert.ok(many.includes(429) && many.includes(200))
  assert.equal((await note(ana.cookie)).status, 200)
})
