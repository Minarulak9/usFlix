import test, { describe } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io } from 'socket.io-client'

const remote = 'https://movie-night-test.ngrok-free.app'
const goodKey = 'test_only_good_key_000000'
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
function kit(t, deskPort, key = goodKey) {
  const desk = 'http://127.0.0.1:' + deskPort,
    port = deskPort + 1,
    dir = mkdtempSync(join(tmpdir(), 'usflix-date-')),
    keyFile = join(dir, 'ngrok.key'),
    logFile = join(dir, 'ngrok.log'),
    check = 4330 + (deskPort - 4300) / 2,
    children = [],
    sockets = []
  if (key) writeFileSync(keyFile, key)
  // Plays the way back in from the internet. "dead" never arrives and "limit" is refused by ngrok.
  const internet = { mode: 'open' }
  const way = createServer((req, res) => {
    if (req.headers.host !== remote.slice(8) || !req.headers['ngrok-skip-browser-warning'])
      return res.writeHead(400).end()
    if (internet.mode === 'dead') return res.writeHead(404).end('ERR_NGROK_3200')
    if (internet.mode === 'limit') return res.writeHead(403).end('<p>ERR_NGROK_725</p>')
    request({ host: '127.0.0.1', port, path: req.url, headers: req.headers }, (r) => r.pipe(res))
      .on('error', () => res.destroy())
      .end()
  }).listen(check, '127.0.0.1')
  t.after(async () => {
    sockets.forEach((s) => s.close())
    way.close()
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
        USFLIX_KEY_FILE: keyFile,
        USFLIX_NGROK: 'tests/fake-ngrok.mjs',
        USFLIX_CHECK: 'http://127.0.0.1:' + check,
        FAKE_NGROK_LOG: logFile,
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
  // Phones arrive through ngrok, which passes on the public host name.
  const call = (method, path, { cookie = '', body, type = 'application/json', from = '7.7.7.7' } = {}) =>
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
            'x-forwarded-for': from,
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
  const enter = (link, more, cookie, from) =>
    call('POST', '/api/join', {
      cookie,
      from,
      body: { protocol: 3, invite: link.split('#')[1], ...more },
    })
  const guest = (v, name = 'Sam', cookie) => enter(v.invite.link, { pin: v.pin, name }, cookie)
  async function phone() {
    await post('/phone')
    return enter((await view()).phone.link)
  }
  async function connect(cookie) {
    const s = io('http://127.0.0.1:' + port, {
      forceNew: true,
      auth: { protocol: 3 },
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
      if (v.remote) assert.ok(v.invite.link.startsWith(remote) && v.invite.qr, v.invite.link)
      return v.remote && v
    }, 'address')
  }
  const post = (path, body) =>
    fetch(desk + path, {
      method: 'POST',
      headers: { origin: desk, 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
  const log = () => (existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n') : [])
  // Waits until connecting stops, and returns what the dashboard then says.
  const stopped = (seconds) =>
    until(
      async () => {
        const v = await view()
        assert.deepEqual([v.remote, v.invite.qr], ['', ''])
        return !v.running && v
      },
      'giving up',
      seconds,
    )
  return {
    ...{ desk, port, dir, keyFile, logFile, internet, launch, start, view, action, post, log, stopped },
    ...{ call, enter, guest, phone, connect, open },
  }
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
  const [host, guest] = [(await k.phone()).cookie, (await k.guest(links)).cookie]
  const a = await k.connect(host),
    b = await k.connect(guest)
  for (const s of [a, b]) {
    s.emit('file', film)
    s.emit('ready', true)
  }
  await until(() => a.view.people.filter((p) => p.ready).length === 2, 'ready')
  return { host, guest, a, b }
}

// Each rehearsal has its own server, ports and database.
describe('movie nights', { concurrency: true }, () => {
  test('two dates run one after the other with nothing left over', { timeout: 45000 }, async (t) => {
    const k = kit(t, 4300)
    let server = await k.start()
    // The address is shown only once it works.
    await k.action('connect')
    const waiting = await k.view()
    assert.deepEqual([waiting.remote, waiting.invite.qr, waiting.running], ['', '', true])
    assert.match(waiting.status, /^Connecting/)
    const first = await until(async () => {
      const v = await k.view()
      return v.remote && v
    }, 'address')
    assert.deepEqual(k.log(), ['forward 127.0.0.1:4301', 'open'])
    assert.ok(first.invite.qr)
    const { host, guest, a, b } = await sit(k, first)
    await a.timeout(2000).emitWithAck('chat', { id: 'message-one', text: 'first night' })
    const { id: photo } = JSON.parse(
      (await k.call('POST', '/api/photos', { cookie: host, body: jpeg, type: 'image/jpeg' })).text,
    )
    const save = (body) => k.call('POST', '/api/surprises', { cookie: host, body })
    assert.equal((await save(plan(1, { kind: 'photo', photo, mode: 'now' }))).status, 204)
    assert.equal((await save(plan(2, { at: 500, mode: 'schedule' }))).status, 204)
    await until(() => b.gifts?.length === 1, 'gift')
    const film = () => ({ rev: a.view.clock.rev, film: a.view.film.version })
    a.emit('command', { action: 'play', ...film() })
    await until(() => a.view.clock.started, 'play')
    a.emit('command', { action: 'seek', pos: 120, ...film() })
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

    await k.action('end')
    await until(() => !a.connected && !b.connected, 'phones leave')
    assert.deepEqual([a.closed, b.closed], ['ended', 'ended'])
    // Both, or the SDK would keep the old session and open the address again by itself.
    await until(() => k.log().slice(-2).join() === 'close,disconnect', 'address closes')
    const ended = await k.view()
    assert.match(ended.status, /Room ended/)
    assert.deepEqual([ended.film, ended.remote, ended.people], [null, '', []])

    await k.action('quit')
    assert.deepEqual(await within(server.gone, 'server exit'), [0, null])

    // The second date, after a complete restart.
    server = await k.start()
    const second = await k.open()
    // The address stays the same, but nothing from the first date opens it.
    assert.equal(second.remote, first.remote)
    assert.notEqual(second.invite.link, first.invite.link)
    assert.equal((await k.guest(first)).status, 403)
    assert.equal(JSON.parse((await k.call('GET', '/api/me', { cookie: guest })).text).status, 'none')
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
    'a new link keeps the room, and guesses from one phone block only that phone',
    { timeout: 30000 },
    async (t) => {
      const k = kit(t, 4302)
      // People who tried the room on this PC do not come along to the internet.
      await k.start()
      const links = await k.open()
      const a = await k.connect((await k.phone()).cookie)
      await a.timeout(2000).emitWithAck('chat', { id: 'message-two', text: 'waiting for you' })
      const sam = await k.guest(links)
      await k.post('/invite')
      const renewed = await k.view()
      assert.notEqual(renewed.invite.link, links.invite.link)
      assert.equal((await k.guest(links, 'Late')).status, 403)
      // Whoever is inside stays inside, also when they tap the old link again.
      const b = await k.connect(sam.cookie)
      assert.equal(b.messages.items[0].text, 'waiting for you')
      assert.equal(JSON.parse((await k.guest(links, 'Sam', sam.cookie)).text).status, 'in')
      b.close()
      await until(async () => !(await k.view()).people.find((p) => p.name === 'Sam').online, 'offline')
      // The address is the last one in the list. The rest is whatever the visitor claims.
      const guess = (from) =>
        k.enter(
          renewed.invite.link,
          { name: 'X', pin: renewed.pin === '0000' ? '1111' : '0000' },
          undefined,
          from,
        )
      for (let i = 0; i < 5; i++) assert.equal((await guess('9.9.9.' + i + ', 1.1.1.1')).status, 403)
      assert.equal((await guess('8.8.8.8, 1.1.1.1')).status, 429)
      assert.equal((await guess('1.1.1.1, 2.2.2.2')).status, 403)
      const broken = await k.call('POST', '/api/join', { body: '{"invite":' })
      assert.deepEqual([broken.status, broken.text], [400, 'Bad Request'])
    },
  )
  test(
    'a crash or a refused key leaves nothing open and explains itself',
    { timeout: 45000 },
    async (t) => {
      const k = kit(t, 4304)
      const crashed = await k.start()
      const before = await k.open()
      // Ends the process without any chance to clean up. The address lived inside it.
      crashed.kill('SIGKILL')
      await within(crashed.gone, 'crashed exit')
      writeFileSync(k.keyFile, 'test_only_revoked_key_000')
      const server = await k.start()
      assert.equal((await k.guest(before)).status, 403)
      await k.post('/name', { name: 'Keep me' })
      await k.action('connect')
      const failed = await k.stopped()
      assert.match(failed.status, /did not accept your key/)
      assert.equal(failed.hostName, 'Keep me')
      // The refusal repeats the key. It must not travel any further.
      assert.doesNotMatch(JSON.stringify(failed) + server.output, /revoked/)

      // A new key works at once. The address is not tried again with the old one.
      assert.equal((await k.post('/key', { key: 'test_only_taken_key_00000' })).status, 204)
      assert.equal((await k.view()).status, '')
      await k.action('connect')
      assert.match((await k.stopped()).status, /already in use/)
      await k.post('/key', { key: 'test_only_offline_key_000' })
      await k.action('connect')
      assert.match((await k.stopped()).status, /Check the internet/)
      await k.post('/key', { key: goodKey })
      assert.equal((await k.open()).status, '')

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

  test('the ngrok key is saved, checked and never shown', { timeout: 30000 }, async (t) => {
    const k = kit(t, 4308, '')
    let server = await k.start({ NGROK_AUTHTOKEN: goodKey })
    assert.equal((await k.view()).key, false)
    assert.equal((await k.action('connect')).status, 409)
    assert.equal((await k.view()).running, false)
    for (const key of ['short', 'two words ' + goodKey, 'a'.repeat(201), 5, null])
      assert.equal((await k.post('/key', { key })).status, 400)
    assert.equal((await k.post('/key', { key: 'a'.repeat(5000) })).status, 413)
    const foreign = await fetch(k.desk + '/key', {
      method: 'POST',
      headers: { origin: 'https://example.org', 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: goodKey }),
    })
    assert.equal(foreign.status, 403)
    assert.equal(existsSync(k.keyFile), false)

    const saved = await k.post('/key', { key: '  ngrok config add-authtoken ' + goodKey + '\n' })
    assert.deepEqual([saved.status, await saved.text()], [204, ''])
    // Protected when the Windows helper has been built, and plain text without it.
    assert.match(readFileSync(k.keyFile, 'utf8'), RegExp('^(dpapi:[A-Za-z0-9+/]+=*|' + goodKey + ')$'))
    const opened = await k.open()
    assert.equal(opened.key, true)
    for (const key of ['', goodKey]) assert.equal((await k.post('/key', { key })).status, 409)
    await k.action('quit')
    await within(server.gone, 'server exit')
    assert.ok(!(JSON.stringify(opened) + server.output).includes(goodKey))

    // Remembered after a restart, until it is forgotten.
    server = await k.start({ USFLIX_NGROK: 'tests/missing.mjs' })
    assert.equal((await k.view()).key, true)
    await k.action('connect')
    assert.match((await k.stopped()).status, /could not start on this PC/)
    assert.equal((await k.post('/key', { key: '' })).status, 204)
    assert.equal((await k.view()).key, false)
    assert.equal(existsSync(k.keyFile), false)
    assert.equal((await k.action('connect')).status, 409)
  })
  test('ending while connecting never brings the address back', { timeout: 30000 }, async (t) => {
    const k = kit(t, 4310, 'test_only_slow_key_000000')
    const server = await k.start()
    await k.action('connect')
    await until(() => k.log().length === 1, 'connecting')
    await k.action('end')
    const ended = await k.view()
    assert.deepEqual([ended.running, ended.remote], [false, ''])
    // Connecting again at once waits until the late address is closed.
    await k.post('/key', { key: goodKey })
    await k.open()
    const again = ['forward 127.0.0.1:4311', 'open']
    assert.deepEqual(k.log(), [...again, 'close', 'disconnect', ...again])

    // The same while the address is being checked.
    await k.action('end')
    k.internet.mode = 'dead'
    await k.action('connect')
    await until(async () => /^Checking/.test((await k.view()).status), 'checking')
    await k.action('end')
    k.internet.mode = 'open'
    await pause(2500)
    const quiet = await k.view()
    assert.deepEqual([quiet.running, quiet.remote], [false, ''])
    assert.match(quiet.status, /Room ended/)
    assert.deepEqual(k.log().slice(-2), ['close', 'disconnect'])

    // Closing UsFlix during the check ends cleanly.
    k.internet.mode = 'dead'
    await k.action('connect')
    await until(async () => /^Checking/.test((await k.view()).status), 'checking again')
    await k.action('quit')
    assert.deepEqual(await within(server.gone, 'server exit'), [0, null])
    assert.doesNotMatch(server.output, /Error|Assertion/)
  })
  test('an address that does not open is never shown', { timeout: 45000 }, async (t) => {
    const k = kit(t, 4312)
    await k.start()
    const before = await k.view()
    k.internet.mode = 'dead'
    await k.action('connect')
    assert.match((await k.stopped(30)).status, /did not open/)
    await until(() => k.log().slice(-2).join() === 'close,disconnect', 'address closes')
    k.internet.mode = 'limit'
    await k.action('connect')
    assert.match((await k.stopped()).status, /used up/)
    // Nothing was reset, because nothing opened.
    assert.equal((await k.view()).invite.link, before.invite.link)
  })
  test('a dropped connection returns without ending the room', { timeout: 30000 }, async (t) => {
    const k = kit(t, 4314)
    await k.start()
    const links = await k.open()
    k.internet.mode = 'dead'
    writeFileSync(k.logFile + '.lost', '')
    const down = await until(async () => {
      const v = await k.view()
      return v.status && v
    }, 'drop')
    assert.match(down.status, /Reconnecting by itself/)
    assert.deepEqual(
      [down.running, down.remote, down.invite.link],
      [true, links.remote, links.invite.link],
    )
    // The network is back before the address is.
    rmSync(k.logFile + '.lost')
    await pause(1000)
    assert.equal((await k.view()).status, down.status)
    k.internet.mode = 'open'
    await until(async () => (await k.view()).status === '', 'return')
    assert.equal((await k.view()).invite.link, links.invite.link)
    assert.deepEqual(k.log(), ['forward 127.0.0.1:4315', 'open'])
  })
})
