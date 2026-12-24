// A test server whose public address is played by a stand-in, and requests that arrive through it.
import { request } from 'node:http'
import { io } from 'socket.io-client'
import { serve, until } from './server.mjs'

export const remote = 'https://movie-night-test.ngrok-free.app'
export async function away(t, port, env = {}) {
  const s = await serve(t, port, {
    USFLIX_NGROK: 'tests/fake-ngrok.mjs',
    USFLIX_CHECK: 'http://127.0.0.1:' + (port + 1),
    FAKE_NGROK_LOG: 'data/test-ngrok-' + port + '.log',
    ...env,
  })
  await s.pc.post('/key', { key: 'test_only_good_key_000000' })
  const open = async () => {
    await s.pc.post('/action/connect')
    await until(async () => (await s.pc.room()).remote)
  }
  await open()
  const ask = (path, { method = 'GET', cookie = '', body, from = '7.7.7.7', headers = {} } = {}) =>
    new Promise((done, fail) => {
      const req = request(
        {
          ...{ host: '127.0.0.1', port: port + 1, path, method, agent: false },
          headers: {
            ...{ host: remote.slice(8), 'x-forwarded-for': from },
            ...(cookie ? { cookie } : {}),
            ...(method === 'GET' ? {} : { origin: remote, 'content-type': 'application/json' }),
            ...headers,
          },
        },
        async (res) => {
          const parts = []
          for await (const part of res) parts.push(part)
          done({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(parts) })
        },
      ).on('error', fail)
      req.end(body)
    })
  async function guest(name, from) {
    const { invite, pin } = await s.pc.room()
    const body = JSON.stringify({ protocol: 3, invite: invite.link.split('#')[1], pin, name })
    const r = await ask('/api/join', { method: 'POST', body, from })
    return { ...JSON.parse(r.bytes), cookie: r.headers['set-cookie']?.[0].split(';')[0] }
  }
  function socket(cookie) {
    const c = io(s.url, {
      forceNew: true,
      auth: { protocol: 3 },
      extraHeaders: { cookie, origin: remote, host: remote.slice(8) },
      transports: ['websocket'],
      reconnection: false,
    })
    t.after(() => c.close())
    c.last = {}
    c.onAny((event, value) => (c.last[event] = value))
    return new Promise((done, fail) =>
      c.on('connect', () => done(c)).on('connect_error', (e) => fail(e)),
    )
  }
  return { ...s, ask, guest, socket, open }
}
