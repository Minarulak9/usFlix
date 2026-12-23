import test, { describe } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io } from 'socket.io-client'

const remote = 'https://movie-night-test.trycloudflare.com'
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(check, what, seconds = 8) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
    const value = await check()
    if (value) return value
    await pause(50)
  }
  assert.fail('Timed out: ' + what)
}
// Waits for something that was started earlier, and says what never came.
const within = (promise, what) => {
  let timer
  return Promise.race([
    promise,
    new Promise((_, fail) => (timer = setTimeout(() => fail(Error('Never happened: ' + what)), 12000))),
  ]).finally(() => clearTimeout(timer))
}
const alive = (pid) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}
function kit(t, deskPort) {
  const desk = 'http://127.0.0.1:' + deskPort,
    port = deskPort + 1,
    dir = mkdtempSync(join(tmpdir(), 'usflix-date-')),
    pidFile = join(dir, 'tunnel.pid'),
    children = [],
    sockets = []
  t.after(async () => {
    sockets.forEach((s) => s.close())
    for (const c of children)
      if (c.exitCode === null && c.signalCode === null) {
        c.kill()
        await once(c, 'exit')
      }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  function launch(more = {}) {
    const child = spawn(process.execPath, ['dist/server/main.js'], {
      env: {
        ...process.env,
        DESK_PORT: String(deskPort),
        ROOM_PORT: String(port),
        USFLIX_DB: join(dir, 'date.sqlite'),
        USFLIX_SURPRISES: join(dir, 'photos'),
        USFLIX_GIFS: join(dir, 'gifs'),
        USFLIX_TUNNEL: 'tests/fake-tunnel.mjs',
        FAKE_TUNNEL_PID: pidFile,
        FAKE_DNS_PORT: String(deskPort + 90),
        USFLIX_RESOLVER: 'http://127.0.0.1:' + (deskPort + 90),
        USFLIX_EDGE: String(port),
        ...more,
      },
      windowsHide: true,
    })
    children.push(child)
    // Listens from the start, so a quick exit cannot be missed.
    child.gone = once(child, 'exit')
    child.output = ''
    for (const out of [child.stdout, child.stderr]) out.on('data', (d) => (child.output += d))
    return child
  }
  async function start(more) {
    const child = launch(more)
    await until(() => {
      assert.equal(child.exitCode, null, child.output)
      return child.output.includes('Dashboard')
    }, 'start')
    return child
  }
  const view = async () => (await fetch(desk + '/room')).json()
  const action = (name) => fetch(desk + '/action/' + name, { method: 'POST', headers: { origin: desk } })
  // Phones arrive through the tunnel, which passes on the public host name.
  const call = (method, path, { cookie = '', body, type = 'application/json' } = {}) =>
    new Promise((done, fail) => {
      const data =
        body === undefined || Buffer.isBuffer(body) || typeof body === 'string'
          ? body
          : JSON.stringify(body)
      const req = request(
        {
          host: '127.0.0.1',
          port,
          method,
          path,
          headers: {
            host: remote.slice(8),
            origin: remote,
            cookie,
            ...(data ? { 'content-type': type } : {}),
          },
        },
        async (res) => {
          let text = ''
          for await (const part of res) text += part
          done({ status: res.statusCode, text, cookie: res.headers['set-cookie']?.[0].split(';')[0] })
        },
      )
      req.on('error', fail)
      req.end(data)
    })
  const enter = (link, cookie) =>
    call('POST', '/api/join', { cookie, body: { invite: link.split('#')[1] } })
  async function connect(cookie) {
    const s = io('http://127.0.0.1:' + port, {
      forceNew: true,
      extraHeaders: { cookie, origin: remote, host: remote.slice(8) },
      transports: ['websocket'],
      reconnection: false,
    })
    sockets.push(s)
    s.on('state', (v) => (s.view = v))
    for (const name of ['messages', 'notes', 'gifts', 'surprises', 'closed'])
      s.on(name, (v) => (s[name] = v))
    s.on('gift', (_, ack) => ack(true))
    await within(
      Promise.race([
        once(s, 'state'),
        once(s, 'connect_error').then(([err]) => Promise.reject(Error('Refused: ' + err.message))),
      ]),
      'first state',
    )
    return s
  }
  async function open() {
    await action('connect')
    return until(async () => {
      const v = await view()
      // A dashboard refresh must never pair the new address with a cancelled link.
      if (v.remote) assert.ok(v.host.startsWith(remote) && v.guest.startsWith(remote), v.host)
      return v.remote && v
    }, 'tunnel')
  }
  return { desk, port, dir, pidFile, launch, start, view, action, call, enter, connect, open }
}
const film = { sample: 'd'.repeat(64), bytes: 5000, duration: 600 }
const plan = (id, more) => ({
  id: 'date-plan-' + id,
  kind: 'letter',
  text: 'plan ' + id,
  at: null,
  mode: 'draft',
  ...more,
})
const jpeg = Buffer.from([
  255, 216, 255, 224, 0, 4, 0, 0, 255, 192, 0, 11, 8, 0, 9, 0, 9, 1, 1, 17, 0, 255, 217,
])
async function sit(k, links) {
  const [host, guest] = [(await k.enter(links.host)).cookie, (await k.enter(links.guest)).cookie]
  const a = await k.connect(host),
    b = await k.connect(guest)
  for (const s of [a, b]) {
    s.emit('file', film)
    s.emit('ready', true)
  }
  await until(() => a.view.seats.host.ready && a.view.seats.guest.ready, 'ready')
  return { host, guest, a, b }
}

// Each rehearsal has its own server, ports and database.
describe('movie nights', { concurrency: true }, () => {
  test('two dates run one after the other with nothing left over', { timeout: 45000 }, async (t) => {
    const k = kit(t, 4300)
    let server = await k.start()
    await fetch(k.desk + '/details', {
      method: 'POST',
      headers: { origin: k.desk, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'First date', download: '' }),
    })
    // The address is shown only once the tunnel says it is connected.
    await k.action('connect')
    await pause(300)
    assert.equal((await k.view()).remote, '')
    const first = await until(async () => {
      const v = await k.view()
      return v.remote && v
    }, 'tunnel')
    assert.equal(first.details.title, 'First date')
    assert.ok(first.qr)
    const { host, guest, a, b } = await sit(k, first)
    await a.timeout(2000).emitWithAck('chat', { id: 'message-one', text: 'first night' })
    const { id: photo } = JSON.parse(
      (await k.call('POST', '/api/photos', { cookie: host, body: jpeg, type: 'image/jpeg' })).text,
    )
    const save = (body) => k.call('POST', '/api/surprises', { cookie: host, body })
    assert.equal((await save(plan(1, { kind: 'photo', photo, mode: 'now' }))).status, 204)
    assert.equal((await save(plan(2, { at: 500, mode: 'schedule' }))).status, 204)
    await until(() => b.gifts?.length === 1, 'gift')
    a.emit('command', { action: 'play', rev: a.view.clock.rev })
    await until(() => a.view.clock.started, 'play')
    a.emit('command', { action: 'seek', pos: 120, rev: a.view.clock.rev })
    await until(() => a.view.clock.pos === 120, 'seek')

    // Starting UsFlix again by accident must not disturb the date.
    const twin = k.launch()
    const [code] = await within(twin.gone, 'twin exit')
    assert.equal(code, 0, twin.output)
    assert.match(twin.output, /already running/)
    assert.doesNotMatch(twin.output, /Error|Assertion/)
    assert.equal((await k.call('GET', '/api/photos/' + photo, { cookie: guest })).status, 200)
    assert.equal(a.surprises.find((s) => s.id === 'date-plan-2').status, 'scheduled')
    assert.ok(a.connected && b.connected)

    const tunnel = Number(readFileSync(k.pidFile, 'utf8'))
    assert.ok(alive(tunnel))
    await k.action('end')
    await until(() => !a.connected && !b.connected, 'phones leave')
    assert.deepEqual([a.closed, b.closed], ['ended', 'ended'])
    await until(() => !alive(tunnel), 'tunnel stops')
    const ended = await k.view()
    assert.match(ended.status, /Room ended/)
    assert.deepEqual([ended.details.title, ended.remote], ['', ''])

    await k.action('quit')
    assert.deepEqual(await within(server.gone, 'server exit'), [0, null])

    // The second date, after a complete restart.
    server = await k.start()
    const second = await k.open()
    assert.notEqual(second.guest, first.guest)
    assert.equal((await k.enter(first.guest)).status, 403)
    assert.equal(JSON.parse((await k.call('GET', '/api/me', { cookie: guest })).text).role, null)
    assert.equal((await k.call('GET', '/api/photos/' + photo, { cookie: host })).status, 404)
    const next = await sit(k, second)
    assert.deepEqual([next.b.messages.items, next.b.notes, next.b.gifts], [[], [], []])
    assert.equal((await k.call('GET', '/api/photos/' + photo, { cookie: next.host })).status, 404)
    assert.deepEqual(
      next.a.surprises.map((s) => [s.id, s.status, s.at]),
      [['date-plan-2', 'draft', 500]],
    )
    assert.deepEqual(readdirSync(join(k.dir, 'photos')), [])
    const { resume } = next.a.view
    assert.ok(resume >= 120 && resume < 160, 'resume at ' + resume)
    await k.action('quit')
    await within(server.gone, 'server exit')
  })
  test(
    'invitations renew without clearing a room and reopen for their own phone',
    { timeout: 30000 },
    async (t) => {
      const k = kit(t, 4302)
      await k.start()
      const links = await k.open()
      assert.deepEqual(links.invites, { host: 'open', guest: 'open' })
      const { cookie } = await k.enter(links.host)
      const a = await k.connect(cookie)
      await a.timeout(2000).emitWithAck('chat', { id: 'message-two', text: 'waiting for you' })
      await k.action('guest')
      const renewed = await k.view()
      assert.notEqual(renewed.guest, links.guest)
      assert.equal((await k.enter(links.guest)).status, 403)
      const guest = await k.enter(renewed.guest)
      const b = await k.connect(guest.cookie)
      assert.equal(b.messages.items[0].text, 'waiting for you')
      // The same phone may tap its link again. Anyone else is refused.
      assert.deepEqual(JSON.parse((await k.enter(renewed.guest, guest.cookie)).text), { role: 'guest' })
      assert.equal((await k.enter(renewed.guest)).status, 403)
      assert.equal((await k.enter(renewed.guest, cookie)).status, 403)
      b.close()
      await until(async () => !(await k.view()).seats.guest.online, 'guest offline')
      assert.equal((await k.view()).invites.guest, 'joined')
      const broken = await k.call('POST', '/api/join', { body: '{"invite":' })
      assert.deepEqual([broken.status, broken.text], [400, 'Bad Request'])
    },
  )
  test(
    'a crash or a failed tunnel leaves nothing open and explains itself',
    { timeout: 45000 },
    async (t) => {
      const k = kit(t, 4304)
      const crashed = await k.start()
      await k.open()
      const tunnel = Number(readFileSync(k.pidFile, 'utf8'))
      assert.ok(alive(tunnel))
      // Ends the process without any chance to clean up. Windows then stops its children too.
      crashed.kill('SIGKILL')
      await within(crashed.gone, 'crashed exit')
      if (process.platform === 'win32') await until(() => !alive(tunnel), 'tunnel stops with the server')
      else process.kill(tunnel)
      await k.start({ FAKE_TUNNEL: 'refuse' })
      await fetch(k.desk + '/details', {
        method: 'POST',
        headers: { origin: k.desk, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Keep me', download: '' }),
      })
      await k.action('connect')
      const failed = await until(async () => {
        const v = await k.view()
        return !v.running && v
      }, 'failure')
      assert.match(failed.status, /Cloudflare refused/)
      assert.deepEqual([failed.remote, failed.details.title], ['', 'Keep me'])

      // A port taken by something else is named in plain words.
      const other = createServer((_, res) => res.end('hello')).listen(4306, '127.0.0.1')
      t.after(() => other.close())
      await once(other, 'listening')
      const blocked = k.launch({ DESK_PORT: '4306', ROOM_PORT: '4307' })
      assert.equal((await within(blocked.gone, 'blocked exit'))[0], 1)
      assert.match(blocked.output, /Another program is using port 4306/)
      assert.doesNotMatch(blocked.output, /at .*\.js/)
    },
  )

  test('a dead address is replaced and never shown', { timeout: 60000 }, async (t) => {
    const k = kit(t, 4308)
    const log = () =>
      readFileSync(k.pidFile + '.log', 'utf8')
        .trim()
        .split('\n')
    let server = await k.start({ FAKE_TUNNEL: 'first', USFLIX_PATIENCE: '2500' })
    await k.action('connect')
    const seen = new Set()
    const opened = await until(
      async () => {
        const v = await k.view()
        seen.add(v.status)
        if (!v.remote) assert.equal(v.qr, '')
        return v.remote && v
      },
      'second address',
      25,
    )
    assert.ok([...seen].some((s) => /Checking that phones.*0:0/.test(s)))
    assert.ok([...seen].some((s) => /trying a new one/i.test(s)))
    assert.deepEqual([opened.status, log().length], ['', 2])
    assert.ok(!log()[0].includes('http2') && log()[1].includes('--protocol http2'))
    await k.action('quit')
    await within(server.gone, 'server exit')

    // Every address is dead.
    server = await k.start({ FAKE_TUNNEL: 'dead', USFLIX_PATIENCE: '500' })
    await k.action('connect')
    const failed = await until(
      async () => {
        const v = await k.view()
        assert.equal(v.remote, '')
        return !v.running && v
      },
      'giving up',
      25,
    )
    assert.match(failed.status, /addresses do not work right now/)
    assert.equal(log().length, 4)
    // Ending the room while checking must not bring a new tunnel back.
    await k.action('connect')
    await until(async () => /Checking/.test((await k.view()).status), 'checking')
    await k.action('end')
    await pause(3500)
    assert.equal((await k.view()).running, false)
    assert.equal(log().length, 5)
    await k.action('quit')
    await within(server.gone, 'server exit')

    // A late address is worth waiting for. Starting over would only restart the wait.
    server = await k.start({ FAKE_TUNNEL: 'slow' })
    await k.action('connect')
    await until(async () => (await k.view()).remote, 'slow address', 15)
    assert.equal(log().length, 6)
    await k.action('quit')
    await within(server.gone, 'server exit')

    // A network that blocks the lookup must not block movie night.
    await k.start({ FAKE_TUNNEL: 'blocked', USFLIX_PATIENCE: '500' })
    assert.match((await k.open()).status, /did not let UsFlix test/)
  })
})
