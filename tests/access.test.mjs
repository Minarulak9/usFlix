import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { io } from 'socket.io-client'
const desk = 'http://127.0.0.1:4220',
  room = 'http://127.0.0.1:4221'
test(
  'separate dashboard, explicit single use links, private media, revoke and reset',
  { timeout: 12000 },
  async (t) => {
    const child = spawn(process.execPath, ['dist/server/main.js'], {
      env: {
        ...process.env,
        DESK_PORT: '4220',
        ROOM_PORT: '4221',
        USFLIX_DB: ':memory:',
        USFLIX_SURPRISES: 'data/test-surprises',
        USFLIX_KEY_FILE: tmpdir() + '/usflix-no-key',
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
    const { host, guest } = await links()
    const details = (download) =>
      fetch(desk + '/details', {
        method: 'POST',
        headers: { origin: desk, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Our movie', download }),
      })
    assert.equal((await details('http://example.org')).status, 400)
    assert.equal((await details('https://example.org/movie')).status, 204)
    assert.equal((await links()).details.title, 'Our movie')
    assert.notEqual(host, guest)
    assert.equal((await fetch(room + '/room')).status, 404)
    assert.equal((await fetch(room + '/data/ngrok.key')).status, 404)
    assert.equal((await fetch(guest)).status, 200)
    assert.equal((await links()).guest, guest)
    const join = (link, origin = room) =>
      fetch(room + '/api/join', {
        method: 'POST',
        headers: { origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ invite: link.split('#')[1] }),
      })
    assert.equal((await join(host, 'https://example.org')).status, 403)
    const first = await join(host)
    const cookie = first.headers.get('set-cookie').split(';')[0]
    assert.equal((await first.json()).role, 'host')
    assert.equal((await join(host)).status, 403)
    const socket = io(room, {
      extraHeaders: { cookie, origin: room },
      transports: ['websocket'],
      reconnection: false,
    })
    t.after(() => socket.close())
    await once(socket, 'connect')
    const duplicate = io(room, {
      forceNew: true,
      extraHeaders: { cookie, origin: room },
      transports: ['websocket'],
      reconnection: false,
    })
    t.after(() => duplicate.close())
    await once(duplicate, 'connect_error')
    const response = await fetch(room + '/api/notes', { method: 'POST', headers: { origin: room } })
    assert.equal(response.status, 401)
    const badNote = await fetch(room + '/api/notes', {
      method: 'POST',
      headers: { origin: room, cookie, 'Content-Type': 'audio/wav' },
      body: 'bad',
    })
    assert.equal(badNote.status, 400)
    for (const [headers, status] of [
      [{ origin: room }, 401],
      [{ origin: room, cookie }, 400],
    ]) {
      const r = await fetch(room + '/api/pictures', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'image/jpeg' },
        body: 'bad',
      })
      assert.equal(r.status, status)
    }
    assert.equal((await fetch(room + '/api/pictures/unknown')).status, 404)
    assert.equal(
      (await fetch(desk + '/action/end', { method: 'POST', headers: { origin: room } })).status,
      403,
    )
    const action = async (id) =>
      fetch(desk + '/action/' + id, { method: 'POST', headers: { origin: desk } })
    await action('guest')
    assert.equal((await join(guest)).status, 403)
    assert.equal((await join((await links()).guest)).status, 200)
    await action('end')
    assert.equal((await links()).details.download, '')
    assert.equal((await (await fetch(room + '/api/me', { headers: { cookie } })).json()).role, null)
  },
)
