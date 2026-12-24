// Starts a private copy of the server for a test, and talks to it like the pages do.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io } from 'socket.io-client'
import { desk } from './helpers.mjs'

export async function serve(t, port, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'usflix-test-'))
  const child = spawn(process.execPath, ['dist/server/main.js'], {
    env: {
      ...process.env,
      DESK_PORT: String(port),
      ROOM_PORT: String(port + 1),
      USFLIX_DB: ':memory:',
      USFLIX_SURPRISES: join(dir, 'surprises'),
      USFLIX_GIFS: join(dir, 'gifs'),
      // Never this PC's own ngrok key.
      USFLIX_KEY_FILE: join(dir, 'test.key'),
      ...env,
    },
    windowsHide: true,
  })
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill()
      await once(child, 'exit')
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  // Fail at once when the server cannot start.
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => Promise.reject(Error('Server stopped'))),
  ])
  const pc = desk(port),
    url = 'http://127.0.0.1:' + (port + 1)
  const code = (link) => link.split('#')[1]
  async function join_(body, headers = {}) {
    const r = await fetch(url + '/api/join', {
      method: 'POST',
      headers: { origin: url, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ protocol: 2, ...body }),
    })
    const cookie = r.headers.get('set-cookie')?.split(';')[0]
    return { status: r.status, cookie, ...(await r.json().catch(() => ({}))) }
  }
  async function guest(name, more = {}, headers) {
    const { invite, pin } = await pc.room()
    return join_({ invite: code(invite.link), pin, name, ...more }, headers)
  }
  async function phone() {
    await pc.post('/phone')
    return join_({ invite: code((await pc.room()).phone.link) })
  }
  // Remembers the last value of every event.
  async function connect(cookie, auth = {}) {
    const socket = io(url, {
      forceNew: true,
      auth: { protocol: 2, ...auth },
      extraHeaders: { cookie, origin: url },
      transports: ['websocket'],
      reconnection: false,
    })
    t.after(() => socket.close())
    socket.last = {}
    socket.seen = []
    socket.onAny((event, value) => {
      socket.last[event] = value
      socket.seen.push([event, value])
    })
    await Promise.race([
      once(socket, 'connect'),
      once(socket, 'connect_error').then(([e]) => Promise.reject(e)),
    ])
    return socket
  }
  return { child, dir, pc, url, code, join: join_, guest, phone, connect }
}
export async function until(check, ms = 5000) {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 25))) {
    const value = await check()
    if (value) return value
    if (Date.now() > end) throw Error('Waited too long: ' + check)
  }
}
