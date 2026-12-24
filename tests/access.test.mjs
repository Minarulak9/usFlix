import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { Access, cleanName, Throttle } from '../dist/server/access.js'
import { serve, until } from './server.mjs'

const file = { sample: 'c'.repeat(64), bytes: 5000, duration: 90 }

test('names are tidy, short and cannot hide anything', () => {
  assert.equal(cleanName('  Sam \n  Lee '), 'Sam Lee')
  assert.equal(cleanName('A\u202Eb\u200Bc'), 'Abc')
  assert.equal(cleanName('👩‍🚀'.repeat(40)).length > 0, true)
  assert.equal([...cleanName('x'.repeat(100))].length, 24)
  for (const bad of ['', '   ', '\u200B', null, 5, {}, 'x'.repeat(500)]) assert.equal(cleanName(bad), '')
})
test('guessing slows down per visitor, and never for somebody else', () => {
  const t = new Throttle()
  for (let i = 0; i < 4; i++) t.fail('a', 1000)
  assert.equal(t.wait('a', 1000), 0)
  t.fail('a', 1000)
  assert.equal(t.wait('a', 1000), 30000)
  assert.equal(t.wait('b', 1000), 0)
  for (let i = 0; i < 5; i++) t.fail('a', 40000)
  assert.equal(t.wait('a', 40000), 60000)
  for (let i = 0; i < 600; i++) t.fail('visitor ' + i, 41000)
  assert.equal(t.wait('a', 41000), 0, 'the list stays small')
})
test('the PIN has four digits, keeps leading zeros and gives up after many guesses', () => {
  const a = new Access()
  for (let i = 0; i < 300; i++) {
    a.renewPin()
    assert.match(a.pin, /^\d{4}$/)
  }
  a.pin = '0042'
  const { token } = a.invite
  assert.equal(a.check('x', token, '0042'), null)
  assert.deepEqual(a.check('x', token, '42'), { error: 'pin' })
  assert.deepEqual(a.check('x', token, 42), { error: 'pin' })
  for (let i = 0; i < 60; i++) a.check('source ' + i, token, '9999')
  assert.ok(a.guarded)
  assert.deepEqual(a.check('fresh', token, '0042'), { error: 'locked' })
  a.renewPin()
  assert.equal(a.check('fresh', token, a.pin), null)
})
test('invitations end, and a phone code works once', () => {
  const a = new Access()
  const old = a.invite.token
  assert.deepEqual(a.check('x', old, a.pin, a.invite.expires + 1), { error: 'link' })
  a.renewInvite()
  assert.deepEqual(a.check('x', old, a.pin), { error: 'link' })
  const first = a.pair('phone'),
    second = a.pair('phone')
  assert.deepEqual(a.usePairing('x', first), { error: 'link' })
  assert.equal(a.usePairing('x', second).member.seat, 'phone')
  assert.deepEqual(a.usePairing('x', second), { error: 'link' })
  const late = a.pair('pc')
  assert.deepEqual(a.usePairing('x', late, Date.now() + 700000), { error: 'link' })
  // A guest invitation is never a way to become the host.
  assert.deepEqual(a.usePairing('y', a.invite.token), { error: 'link' })
})
test('the same name twice stays readable', () => {
  const a = new Access()
  assert.equal(a.unique('Sam', ['Ana']), 'Sam')
  assert.equal(a.unique('sam', ['Sam', 'sam 2']), 'sam 3')
  assert.ok([...a.unique('x'.repeat(24), ['x'.repeat(24)])].length <= 24)
})

test('one invitation lets several people in, and nothing private is public', async (t) => {
  const s = await serve(t, 4220)
  const { pc, url } = s
  for (const path of ['/room', '/film/abc', '/health', '/data/ngrok.key', '/action/end'])
    assert.equal((await fetch(url + path)).status, 404, path)
  assert.equal(
    (await fetch(pc.url + '/action/end', { method: 'POST', headers: { origin: url } })).status,
    403,
  )
  const spying = { 'sec-fetch-site': 'cross-site' }
  assert.equal((await fetch(pc.url + '/room', { headers: spying })).status, 403)

  // Link previews only look. They cannot use anything up.
  const { invite } = await pc.room()
  assert.equal((await fetch(invite.link)).status, 200)
  assert.equal((await s.guest('Sam', {}, { origin: 'https://example.org' })).status, 403)
  assert.equal((await s.guest('Sam', { protocol: 1 })).error, 'update')
  assert.equal((await s.guest(' ')).error, 'name')
  assert.equal((await s.guest('Sam', { seat: 'pc', role: 'host', remote: true })).seat, 'guest')
  const sam = await s.guest('Sam'),
    ana = await s.guest('Ana')
  assert.deepEqual([sam.status, ana.status], ['in', 'in'])
  assert.notEqual(sam.cookie, ana.cookie)
  assert.equal(
    (await s.guest('Someone', {}, { cookie: ana.cookie })).id,
    ana.id,
    'the same browser keeps its place',
  )
  assert.deepEqual(
    (await pc.room()).people.map((p) => p.name),
    ['Sam', 'Sam 2', 'Ana'],
  )
  const a = await s.connect(sam.cookie)
  await until(() => a.last.state)
  const text = JSON.stringify(a.seen)
  const { pin, invite: now } = await pc.room()
  for (const secret of [s.code(now.link), sam.cookie.slice(7), '"' + pin + '"', 'approval', 'locked'])
    assert.ok(!text.includes(secret), secret)
  assert.equal(a.last.surprises, undefined)
  await assert.rejects(s.connect(sam.cookie), /another tab/)
  await assert.rejects(s.connect(ana.cookie, { protocol: 1 }), /update/)

  // Uploads need a place and real content.
  for (const [path, type] of [
    ['/api/notes', 'audio/wav'],
    ['/api/pictures', 'image/jpeg'],
  ])
    for (const [cookie, status] of [
      ['', 401],
      [sam.cookie, 400],
    ]) {
      const r = await fetch(url + path, {
        method: 'POST',
        headers: { origin: url, cookie, 'Content-Type': type },
        body: 'bad',
      })
      assert.equal(r.status, status)
    }
  for (const path of ['/api/surprises', '/api/photos/' + 'a'.repeat(64)])
    assert.equal((await fetch(url + path, { headers: { cookie: sam.cookie } })).status, 404)
})
test('seven guests fit, the last place goes to one person, and the host always gets in', async (t) => {
  const s = await serve(t, 4222)
  for (let i = 1; i <= 6; i++) assert.equal((await s.guest('Guest ' + i)).status, 'in')
  const race = await Promise.all(['A', 'B', 'C'].map((n) => s.guest(n)))
  assert.deepEqual(race.map((r) => r.error ?? r.status).sort(), ['full', 'full', 'in'])
  const host = await s.phone()
  assert.deepEqual([host.status, host.seat], ['in', 'phone'])
  assert.equal((await s.pc.room()).people.length, 8)
  assert.equal((await s.guest('Ninth')).error, 'full')
})
test('asking first, refusing, locking, removing and a new link', async (t) => {
  const s = await serve(t, 4224),
    { pc } = s
  const me = async (cookie) => (await fetch(s.url + '/api/me', { headers: { cookie } })).json()
  assert.equal((await pc.post('/settings', { approval: 'yes' })).status, 400)
  await pc.post('/settings', { approval: true })
  const sam = await s.guest('Sam'),
    ana = await s.guest('Ana')
  assert.equal(sam.status, 'waiting')
  await assert.rejects(s.connect(sam.cookie))
  assert.deepEqual((await pc.room()).people, [])
  await pc.post(`/people/${sam.id}/admit`)
  await pc.post(`/people/${ana.id}/refuse`)
  assert.deepEqual([(await me(sam.cookie)).status, (await me(ana.cookie)).status], ['in', 'refused'])
  assert.equal((await s.guest('Ana', {}, { cookie: ana.cookie })).error, 'removed')

  await pc.post('/settings', { approval: false, locked: true })
  assert.equal((await s.guest('Late')).error, 'locked')
  await pc.post('/settings', { locked: false })

  const socket = await s.connect(sam.cookie)
  const [reason] = await Promise.all([once(socket, 'closed'), pc.post(`/people/${sam.id}/remove`)])
  assert.equal(reason[0], 'removed')
  await assert.rejects(s.connect(sam.cookie))
  assert.equal((await s.guest('Sam', {}, { cookie: sam.cookie })).error, 'removed')

  const old = await pc.room()
  await pc.post('/invite')
  assert.equal(
    (await s.join({ invite: s.code(old.invite.link), pin: old.pin, name: 'Old' })).error,
    'link',
  )
  // A new link is a new welcome.
  assert.equal((await s.guest('Sam', {}, { cookie: sam.cookie })).status, 'in')
  await pc.post('/action/end')
  assert.equal((await me(sam.cookie)).status, 'none')
})
test('guests cannot act as the host, and a new host phone replaces the old one', async (t) => {
  const s = await serve(t, 4226),
    { pc } = s
  const invite = s.code((await pc.room()).invite.link)
  assert.equal((await s.join({ invite: 'host-' + invite })).error, 'link')
  const first = await s.phone(),
    host = await s.connect(first.cookie),
    sam = await s.connect((await s.guest('Sam')).cookie),
    ana = await s.connect((await s.guest('Ana')).cookie)
  for (const socket of [host, sam]) {
    socket.emit('file', file)
    socket.emit('ready', true)
  }
  const state = await until(
    () => sam.last.state?.people.filter((p) => p.ready).length === 2 && sam.last.state,
  )
  const cmd = (action, more) => ({
    action,
    rev: sam.last.state.clock.rev,
    film: state.film.version,
    ...more,
  })
  assert.deepEqual(await sam.emitWithAck('command', cmd('play')), { error: 'denied' })
  sam.emit('remote', true)
  sam.emit('ready', 'yes')
  assert.deepEqual(await host.emitWithAck('command', cmd('play')), { error: 'waiting' })
  assert.deepEqual(await host.emitWithAck('command', cmd('play', { partial: true })), { ok: true })
  await until(() => ana.last.state.clock.playing)
  await pc.post('/settings', { control: 'host' })
  assert.deepEqual(await sam.emitWithAck('command', cmd('pause')), { error: 'denied' })
  await pc.post('/settings', { control: 'everyone' })
  assert.equal(sam.last.state.people.find((p) => p.name === 'Sam').remote, false)
  // Two at once: exactly one wins, and the other gets the new state.
  const both = await Promise.all([
    sam.emitWithAck('command', cmd('pause')),
    host.emitWithAck('command', cmd('seek', { pos: 30 })),
  ])
  assert.deepEqual(both.map((o) => o.error ?? 'ok').sort(), ['ok', 'stale'])
  const [[reason]] = await Promise.all([once(host, 'closed'), s.phone()])
  assert.equal(reason, 'replaced')
  await assert.rejects(s.connect(first.cookie))
})
test('wrong PINs wait their turn', async (t) => {
  const s = await serve(t, 4228)
  const { pin } = await s.pc.room()
  const wrong = pin === '1111' ? '2222' : '1111'
  const errors = []
  for (let i = 0; i < 6; i++) errors.push((await s.guest('Sam', { pin: wrong })).error)
  assert.deepEqual(errors, ['pin', 'pin', 'pin', 'pin', 'pin', 'slow'])
  const blocked = await s.guest('Sam')
  assert.equal(blocked.error, 'slow')
  assert.ok(blocked.wait > 20 && blocked.wait <= 30)
  await s.pc.post('/pin')
  assert.equal((await s.guest('Sam')).status, 'in')
})
