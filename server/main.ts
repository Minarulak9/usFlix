import express, { type Response } from 'express'
import { createServer, type IncomingMessage } from 'node:http'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import QRCode from 'qrcode'
import { Server, type Socket } from 'socket.io'
import { Access, Allowance, cleanName, Pace, type Member } from './access.js'
import { Room } from './timeline.js'
import { disk, History } from './history.js'
import { pages } from './assets.js'
import { Diagnostics, healthOf, STUTTER, type Health } from './diagnostics.js'
import { inside } from './setup.js'
import { budgets, Traffic } from './traffic.js'
import { Chat, bucket } from './chat.js'
import { Gifs } from './gifs.js'
import { Surprises } from './surprises.js'
import { Extras } from './extras.js'
import { Online } from './online.js'
import { Film } from './film.js'
import { canPick, hasHelper, pickMovie } from './native.js'
import { Engine } from './helper.js'
import { Call } from './call.js'
import { callUpload, MOST_AT_ONCE, Share, speedLimits } from './share.js'
import { bring, BringError, oldFolder } from './bring.js'
import { obey, owned, tell } from './owner.js'
import { looksLikeKey, readKey, readOldKey, saveKey } from './address.js'
import { alreadyRunning, bind, openBrowser, openFolder } from './startup.js'
import {
  active,
  CAPACITY,
  emojis,
  HOST_LINK,
  isHost,
  NOTE_LIMIT,
  OFFER_LIMIT,
  position,
  PROTOCOL,
  type Author,
  type Closing,
  type JoinProblem,
  type JoinReply,
  type Me,
  type Note,
  type Outcome,
  type Receipt,
  type Reaction,
} from '../shared/room.js'
import type { DeskView } from '../shared/desk.js'
import { readLink } from '../shared/sites.js'

const port = Number(process.env.ROOM_PORT || 4171),
  admin = Number(process.env.DESK_PORT || 4170)
const local = 'http://127.0.0.1:' + port,
  desk = 'http://127.0.0.1:' + admin
const version: string = JSON.parse(readFileSync(inside('package.json'), 'utf8')).version
const key = () => randomBytes(32).toString('hex')
const app = express(),
  consoleApp = express(),
  http = createServer(app),
  consoleHttp = createServer(consoleApp)
// Claim both ports before opening any saved data. A second copy must not touch the
// surprises of a movie night that is already running.
for (const [server, wanted] of [
  [consoleHttp, admin],
  [http, port],
] as const) {
  if (await bind(server, wanted)) continue
  if (await alreadyRunning(desk)) {
    console.log('UsFlix is already running. Opening its dashboard.')
    openBrowser(desk)
    process.exit(0)
  }
  console.error('Another program is using port ' + wanted + '. Close it and start UsFlix again.')
  process.exit(1)
}
// Everything below runs without waiting, so no request arrives before its route exists.
const places = {
  database: process.env.USFLIX_DB || 'data/playback.sqlite',
  gifs: process.env.USFLIX_GIFS || 'media/gifs',
  photos: process.env.USFLIX_SURPRISES || 'media/surprises',
}
const history = new History(places.database)
const traffic = new Traffic(history.db),
  journal = new Diagnostics(),
  pace = new Pace()
disk.changed = (failing) => journal.note(failing ? 'saving failed' : 'saving works again')
const proof = key()
let room = new Room(),
  access = new Access(),
  ngrokKey = readKey(),
  hostName = history.name() || 'Host',
  film: Film | undefined,
  filmStatus: 'ok' | 'missing' | 'changed' = 'ok'
const opened = () => {
  traffic.begin()
  journal.note('room opened')
  // Links made for testing on this PC must not open the public room.
  for (const m of access.list()) if (m.seat === 'guest') dismiss(m, 'replaced')
  access.renewInvite()
}
const online = new Online('127.0.0.1:' + port, proof, opened, (what) => journal.note(what))
const engine = new Engine(),
  share = new Share(engine, () => {
    if (share.problem) journal.note('sending stopped by a problem')
    room.state.settings.share = share.on
    publish()
  })
engine.listen(
  () => {},
  () => journal.note('helper stopped'),
)
const call = new Call(engine, () => {
  share.reserve(callUpload(call.people))
  publish()
})
const health = new Map<string, Health>()
const sockets = new Map<string, Socket>()
const clips = new Map<string, { meta: Note; bytes: Buffer }>()
const gifs = new Gifs(places.gifs)
const chat = new Chat((id) => extras.on && gifs.has(id))
const newExtras = () =>
  new Extras(() => {
    room.state.settings.extras = false
    publish()
  })
let extras = newExtras()
const surprises: Surprises = new Surprises(history.db, places.photos, () => tellHost())

// Addressed to the host's own devices. Nothing about plans is ever broadcast.
function tellHost() {
  for (const m of access.list()) if (isHost(m)) sockets.get(m.id)?.emit('surprises', surprises.list())
}
function tellGifts() {
  for (const m of access.list()) sockets.get(m.id)?.emit('gifts', giftsFor(m))
}
const giftsFor = (m: Member) => (isHost(m) ? surprises.delivered() : surprises.releasedTo(m.id))
const author = (m: Member): Author => ({
  id: m.id,
  name: m.name,
  host: isHost(m),
})
// The loudest moment in each part of a voice message, from 0 to 9.
function wave(wav: Buffer) {
  const samples = Math.floor((wav.length - 44) / 2),
    bars = 28
  const peaks = Array.from({ length: bars }, (_, i) => {
    let peak = 0
    for (
      let n = Math.floor((samples * i) / bars), end = Math.floor((samples * (i + 1)) / bars);
      n < end;
      n++
    )
      peak = Math.max(peak, Math.abs(wav.readInt16LE(44 + n * 2)))
    return peak
  })
  const top = Math.max(...peaks, 1500)
  return peaks.map((p) => Math.round((9 * p) / top))
}
const throughNgrok = (req: IncomingMessage) => req.headers.host !== local.slice(7)
traffic.watch(http, (req) => !!online.remote && req.headers.host === online.remote.slice(8))
const notes = () => [...clips.values()].map((v) => v.meta)
function allowed(req: IncomingMessage) {
  const { remote } = online,
    { host, origin } = req.headers
  const from = origin || (host === local.slice(7) ? local : 'https://' + host)
  return (
    (from === local || (!!remote && from === remote)) &&
    (host === local.slice(7) || (!!remote && host === remote.slice(8)))
  )
}
function visitor(req: IncomingMessage) {
  return access.bySession(req.headers.cookie?.match(/(?:^|;\s*)usflix=([a-f0-9]{64})(?:;|$)/)?.[1])
}
function who(req: IncomingMessage) {
  const member = visitor(req)
  return member?.status === 'in' ? member : undefined
}
// ngrok adds the visitor's address at the end. Anything before that is the visitor's own claim.
function source(req: IncomingMessage) {
  if (req.headers.host === local.slice(7)) return 'this PC'
  return (
    String(req.headers['x-forwarded-for'] ?? '')
      .split(',')
      .at(-1)!
      .trim() || 'unknown'
  )
}
for (const site of [app, consoleApp]) {
  site.disable('x-powered-by')
  site.use((req, res, next) => {
    // The movie plays from the private side, and only for a page opened on this PC.
    const here = req.headers.host === local.slice(7),
      media = here ? ' ' + desk : '',
      // Older versions of Safari do not count the live connection as part of 'self'.
      live = here ? ' ws://' + local.slice(7) : online.remote ? ' wss://' + online.remote.slice(8) : ''
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy':
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:" +
        media +
        "; worker-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'" +
        live,
    })
    next()
  })
}
app.use((req, res, next) => {
  // Pages on this PC cost nothing, and reach only this PC.
  if (!throughNgrok(req) || pace.ok(source(req))) return next()
  journal.note('visitor slowed down')
  res.sendStatus(429)
})
// Lets this server recognise itself through the public address. It reveals nothing.
app.get('/api/up', (_, res) => res.send(proof))
app.use((req, res, next) => {
  if (!allowed(req) || (req.method !== 'GET' && !req.headers.origin)) return res.sendStatus(403)
  next()
})
const io = new Server(http, {
  serveClient: false,
  maxHttpBufferSize: 8192,
  pingInterval: 3000,
  pingTimeout: 5000,
  allowRequest: (req, cb) => cb(null, allowed(req) && !!who(req)),
})
function publish() {
  const state = room.state
  state.call = call.people
  if (!state.clock.started) state.resume = history.read(state)
  else if (!state.clock.playing) history.save(state)
  io.emit('state', state)
}
setInterval(() => {
  wake()
  if (room.state.clock.playing) history.save(room.state)
  traffic.save()
}, 5000).unref()

// Gives a member a place in the room. Everything before this is only a request.
function admit(member: Member) {
  member.status = 'in'
  if (!isHost(member))
    member.name = access.unique(member.name, [
      hostName,
      ...access
        .list()
        .filter((m) => m !== member && m.status === 'in')
        .map((m) => m.name),
    ])
  room.add(member.id, member.name, member.seat, member.remote)
  publish()
}
// Takes the place away at once, wherever that device is.
function dismiss(member: Member, reason: Closing) {
  const socket = sockets.get(member.id)
  sockets.delete(member.id)
  health.delete(member.id)
  if (reason === 'removed') access.refuse(member)
  else access.forget(member)
  share.forget(member.id)
  call.leave(member.id)
  room.remove(member.id)
  if (!isHost(member)) surprises.guestLeft(member.id)
  socket?.emit('closed', reason)
  socket?.disconnect(true)
}
// One place always stays free for the host.
function hasRoom(now = Date.now()) {
  const guests = access.list().filter((m) => m.seat === 'guest' && m.status === 'in')
  if (guests.length < CAPACITY - 1) return true
  // Somebody who left long ago makes way for somebody who is here.
  const gone = guests
    .filter((m) => !sockets.has(m.id) && now - m.since > 120000)
    .sort((a, b) => a.since - b.since)[0]
  if (gone) dismiss(gone, 'replaced')
  return !!gone
}
app.post('/api/join', express.json({ limit: 1024 }), (req, res) => {
  const { protocol, invite, pin, name } = req.body ?? {},
    from = source(req),
    known = visitor(req)
  const reply = (body: JoinReply, code = 200) => res.status(code).json(body)
  const refuse = (error: JoinProblem, wait?: number) =>
    reply(
      { error, ...(wait ? { wait } : {}) },
      error === 'slow' ? 429 : ['full', 'name', 'update'].includes(error) ? 409 : 403,
    )
  const enter = (member: Member) => {
    res.cookie('usflix', member.session, {
      httpOnly: true,
      sameSite: 'strict',
      secure: req.headers.origin !== local,
      path: '/',
    })
    reply({
      status: member.status === 'in' ? 'in' : 'waiting',
      id: member.id,
      seat: member.seat,
    })
  }
  if (protocol !== PROTOCOL) return refuse('update')
  if (typeof invite === 'string' && invite.startsWith(HOST_LINK)) {
    const problem = access.usePairing(from, invite.slice(HOST_LINK.length))
    if ('error' in problem) {
      // Tapping the same code again returns to the place it already opened.
      if (known && isHost(known) && known.status === 'in' && problem.error === 'link')
        return enter(known)
      return refuse(problem.error, problem.wait)
    }
    const { member } = problem
    if (known) dismiss(known, 'replaced')
    const before = access.list().find((m) => m.seat === member.seat && m !== member)
    if (before) dismiss(before, 'replaced')
    member.name = hostName
    admit(member)
    return enter(member)
  }
  if (known?.status === 'refused') return refuse('removed')
  if (known) return enter(known)
  const problem = access.check(from, invite, pin)
  if (problem) return refuse(problem.error, problem.wait)
  const label = cleanName(name)
  if (!label) return refuse('name')
  // Nothing waits between this check and taking the place, so two people cannot share the last one.
  if (!access.approval && !hasRoom()) return refuse('full')
  if (access.approval && access.list().filter((m) => m.status === 'waiting').length >= 20)
    return refuse('full')
  const member = access.enroll(label, 'guest', 'waiting')
  if (!access.approval) admit(member)
  enter(member)
})
app.post('/api/leave', (req, res) => {
  const member = visitor(req)
  if (member && member.status !== 'refused') {
    dismiss(member, 'replaced')
    publish()
  }
  res.sendStatus(204)
})
app.get('/api/me', (req, res) => {
  const m = visitor(req)
  const me: Me = {
    protocol: PROTOCOL,
    status: m?.status ?? 'none',
    id: m?.id ?? '',
    seat: m?.seat ?? null,
  }
  if (m) m.since = Date.now()
  res.json(me)
})
// Everybody who may add a photo or a voice message, at a pace that people can keep up.
const uploads = new WeakMap<Member, () => boolean>()
const mayAdd: express.RequestHandler = (req, res, next) => {
  const member = who(req)
  if (!member) return res.sendStatus(401)
  if (!extras.on) return res.sendStatus(409)
  if (!uploads.has(member)) uploads.set(member, bucket(20, 60000))
  if (!uploads.get(member)!()) return res.sendStatus(429)
  next()
}
// Counts what a photo, GIF or voice message costs on its way in or out.
function carry(req: IncomingMessage, bytes: Buffer) {
  if (throughNgrok(req)) extras.count(bytes.length)
}
const allowances = new WeakMap<Member, Allowance>()
function deliver(req: IncomingMessage, res: Response, type: string, bytes: Buffer) {
  const member = who(req)
  if (!member) return res.sendStatus(404)
  if (throughNgrok(req)) {
    if (!allowances.has(member)) allowances.set(member, new Allowance())
    if (!allowances.get(member)!.take(bytes.length)) return res.status(429).end()
  }
  carry(req, bytes)
  res.type(type).send(bytes)
}
app.get('/api/notes/:id', (req, res) => {
  const item = clips.get(req.params.id)
  if (!who(req) || !item) return res.sendStatus(404)
  deliver(req, res, 'audio/wav', item.bytes)
})
app.post('/api/notes', mayAdd, express.raw({ type: 'audio/wav', limit: 1050000 }), (req, res) => {
  const member = who(req),
    b = req.body
  if (
    !member ||
    !Buffer.isBuffer(b) ||
    b.length < 46 ||
    b.toString('ascii', 0, 4) !== 'RIFF' ||
    b.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
    b.readUInt32LE(16) !== 16 ||
    b.readUInt16LE(20) !== 1 ||
    b.readUInt16LE(22) !== 1 ||
    b.readUInt32LE(24) !== 16000 ||
    b.readUInt16LE(34) !== 16 ||
    b.toString('ascii', 36, 40) !== 'data' ||
    b.readUInt32LE(40) !== b.length - 44
  )
    return res.sendStatus(400)
  const meta: Note = {
    id: key(),
    by: author(member),
    time: Date.now(),
    seconds: (b.length - 44) / 32000,
    wave: wave(b),
  }
  clips.set(meta.id, { meta, bytes: b })
  while (clips.size > NOTE_LIMIT) clips.delete(clips.keys().next().value!)
  io.emit('notes', notes())
  carry(req, b)
  res.json(meta)
})
// Introduces a device to the part that sends the movie. The movie itself never passes here.
const mayFetch: express.RequestHandler = (req, res, next) => {
  if (!who(req)) return res.sendStatus(401)
  if (!share.on) return res.status(409).json({ error: 'off' })
  next()
}
app.post('/api/movie/turn', mayFetch, (req, res) => {
  res.json({ place: share.turn(who(req)!.id) })
})
app.post('/api/movie/connect', mayFetch, express.json({ limit: OFFER_LIMIT }), async (req, res) => {
  const member = who(req)
  if (!member || typeof req.body?.sdp !== 'string') return res.sendStatus(400)
  const answer = await share.connect(member.id, req.body.sdp)
  res.status('error' in answer ? 409 : 200).json(answer)
})
// Joining is always this one deliberate request. Nothing else opens a call connection.
app.post('/api/call/connect', express.json({ limit: OFFER_LIMIT }), async (req, res) => {
  const member = who(req)
  if (!member) return res.sendStatus(401)
  if (typeof req.body?.sdp !== 'string') return res.sendStatus(400)
  if (!room.state.settings.call || !hasHelper()) return res.status(409).json({ error: 'off' })
  if (!sockets.has(member.id)) return res.status(409).json({ error: 'failed' })
  const answer = await call.join(member.id, req.body.sdp)
  res.status('error' in answer ? 409 : 200).json(answer)
})
app.get('/api/gifs', async (req, res) => {
  if (!who(req)) return res.sendStatus(401)
  await gifs.scan()
  res.json(gifs.ids)
})
app.get('/api/gifs/:id', async (req, res) => {
  const bytes = who(req) ? await gifs.load(req.params.id) : null
  if (!bytes) return res.sendStatus(404)
  // The ID is a content hash, so a preloaded copy can be reused for the evening.
  res.set('Cache-Control', 'private, max-age=14400')
  deliver(req, res, 'image/gif', bytes)
})
// Guests get the same answer whether or not a surprise exists.
const hostOnly: express.RequestHandler = (req, res, next) => {
  const member = who(req)
  if (member && isHost(member)) next()
  else res.sendStatus(404)
}
const answer = (res: Response, problem: string | null) =>
  problem ? res.status(problem === 'busy' ? 409 : 400).json({ error: problem }) : res.sendStatus(204)
app.post('/api/surprises', hostOnly, express.json({ limit: 16384 }), (req, res) => {
  followMovie()
  answer(
    res,
    surprises.save(
      req.body,
      {
        started: room.state.clock.started,
        position: position(room.state.clock, Date.now()),
        duration: room.duration(),
      },
      room.state.people.filter((p) => !isHost(p)).map((p) => p.id),
    ),
  )
})
app.post('/api/surprises/:id/cancel', hostOnly, (req, res) => {
  answer(res, surprises.cancel(String(req.params.id)))
})
app.delete('/api/surprises/:id', hostOnly, (req, res) => {
  answer(res, surprises.remove(String(req.params.id)))
})
app.post(
  '/api/photos',
  hostOnly,
  express.raw({ type: 'image/jpeg', limit: 2 * 1024 * 1024 }),
  async (req, res) => {
    const id = Buffer.isBuffer(req.body) ? await surprises.addPhoto(req.body) : null
    if (!id) return res.sendStatus(400)
    res.json({ id })
  },
)
app.get('/api/photos/:id', async (req, res) => {
  const member = who(req)
  const bytes = member
    ? await surprises.photo(req.params.id, isHost(member) ? undefined : member.id)
    : null
  if (!bytes) return res.sendStatus(404)
  deliver(req, res, 'image/jpeg', bytes)
})
app.post(
  '/api/pictures',
  mayAdd,
  express.raw({ type: 'image/jpeg', limit: 2 * 1024 * 1024 }),
  (req, res) => {
    // The seat can be replaced while a photo is still uploading.
    const picture = who(req) && Buffer.isBuffer(req.body) ? chat.addPhoto(req.body) : null
    if (!picture) return res.sendStatus(400)
    carry(req, req.body)
    res.json(picture)
  },
)
app.get('/api/pictures/:id', (req, res) => {
  const bytes = who(req) ? chat.photo(req.params.id) : null
  if (!bytes) return res.sendStatus(404)
  deliver(req, res, 'image/jpeg', bytes)
})
app.use(pages(inside('dist/site')))
io.use((s, next) => {
  const member = who(s.request)
  if (s.handshake.auth?.protocol !== PROTOCOL) return next(new Error('update'))
  if (!member) return next(new Error('expired'))
  if (sockets.get(member.id)?.connected)
    return next(new Error('This room is already open in another tab.'))
  s.data.member = member
  sockets.set(member.id, s)
  next()
})
// A short gap, such as a lift or a quick look at another app, does not disturb the group.
function awhile(id: string, was: boolean) {
  const prior = room
  setTimeout(() => {
    const p = room.find(id)
    if (room !== prior || !p || (p.online && !p.away)) return
    room.lost(p, was)
    publish()
  }, 3000).unref()
}
io.on('connection', (s) => {
  const member: Member = s.data.member,
    { id } = member,
    host = isHost(member),
    me = room.find(id)
  // Removed in the moment between the check and the connection.
  if (!me) return s.disconnect(true)
  // A new page has lost its File object. Keep the old fingerprint until the viewer selects the
  // same movie or replaces it.
  if (me.file && s.handshake.auth?.loaded !== me.file.sample)
    room.change(id, (p) => {
      p.ready = p.checking = false
      p.reselect = true
    })
  journal.note('device connected')
  me.online = true
  me.away = me.fetching = false
  s.emit('notes', notes())
  s.emit('messages', chat.log)
  s.emit('gifts', giftsFor(member))
  if (host) s.emit('surprises', surprises.list())
  if (member.seat === 'pc') s.emit('source', localSource())
  // A reloaded page is never put back into the call.
  if (s.handshake.auth?.call !== true) call.leave(id)
  publish()
  let allowance = 60,
    window = Date.now()
  // Conversation has its own limits so tapping hearts cannot crowd out a pause.
  const mayChat = bucket(20),
    mayReact = bucket(20)
  s.use(([event], next) => {
    if (sockets.get(id) !== s) return
    if (event === 'chat' || event === 'react') return next()
    if (Date.now() - window > 5000) {
      allowance = 60
      window = Date.now()
    }
    if (--allowance >= 0) next()
  })
  s.on('time', (ack) => {
    if (typeof ack === 'function') ack(Date.now())
  })
  s.on('chat', (draft, ack) => {
    const reply = (receipt: Receipt) => {
      if (typeof ack === 'function') ack(receipt)
    }
    if (!mayChat()) return reply({ error: 'busy' })
    const result = chat.add(author(member), draft)
    if (!result) return reply({ error: 'invalid' })
    if (result.fresh) io.emit('message', result.message)
    reply({ message: result.message })
  })
  s.on('react', (emoji) => {
    if (!emojis.includes(emoji) || !mayReact()) return
    const reaction: Reaction = { by: author(member), emoji }
    s.broadcast.emit('reaction', reaction)
  })
  s.on('checking', (checking) => {
    if (typeof checking !== 'boolean' || me.remote) return
    room.change(id, (p) => {
      p.checking = checking
      p.ready = false
      p.reselect = !!p.file
    })
    publish()
  })
  s.on('file', (file) => {
    history.save(room.state)
    if (room.setFile(id, file)) publish()
  })
  s.on('fetching', (value) => {
    if (typeof value !== 'boolean' || me.remote) return
    if (!value) share.leave(id)
    if (me.fetching === value) return
    me.fetching = value
    publish()
  })
  s.on('call', (change, ack) => {
    const problem = call.change(id, change)
    if (typeof ack === 'function') ack(problem)
  })
  s.on('hangup', () => call.leave(id))
  // Only the dashboard shows this, so it is not worth telling everybody.
  s.on('got', (part) => {
    if (Number.isFinite(part)) share.report(id, Math.max(0, Math.min(1, part)))
  })
  // Only for the report on the dashboard.
  s.on('health', (value) => {
    const now = healthOf(value)
    if (now) health.set(id, now)
  })
  s.on('ready', (value) => {
    if (typeof value !== 'boolean' || !me.file || me.checking || me.reselect) return
    room.change(id, (p) => (p.ready = value))
    publish()
  })
  // What happened to this device alone. It never counts as somebody pressing pause.
  s.on('away', (value) => {
    if (typeof value !== 'boolean' || value === me.away) return
    const was = active(room.state, me)
    if (value) {
      me.away = true
      awhile(id, was)
    } else room.change(id, (p) => (p.away = false))
    publish()
  })
  s.on('stall', (value) => {
    if (typeof value === 'boolean' && room.stall(id, value)) publish()
  })
  s.on('remote', (value) => {
    if (typeof value !== 'boolean' || !host || me.remote === value) return
    member.remote = value
    room.change(id, (p) => {
      Object.assign(p, {
        remote: value,
        ready: false,
        checking: false,
        reselect: false,
        file: null,
      })
    })
    publish()
  })
  s.on('command', (cmd, ack) => {
    const outcome = act(id, cmd)
    if ('error' in outcome) s.emit('state', room.state)
    if (typeof ack === 'function') ack(outcome)
  })
  s.on('disconnect', () => {
    if (sockets.get(id) !== s) return
    sockets.delete(id)
    journal.note('device disconnected')
    member.since = Date.now()
    const was = active(room.state, me)
    me.online = false
    publish()
    awhile(id, was)
    setTimeout(() => {
      if (!sockets.has(id)) call.leave(id)
    }, 6000).unref()
    // The movie is sent on a connection of its own. Without the room it ends too, after a while.
    // A device that is still there asks again and goes on where it stopped.
    setTimeout(() => {
      if (!sockets.has(id)) share.leave(id)
    }, 120000).unref()
  })
})
function act(id: string | null, cmd: any): Outcome {
  // Release what is already due before the position moves.
  followMovie()
  const outcome = room.command(id, cmd)
  if ('ok' in outcome) {
    if (cmd.action === 'seek' || cmd.action === 'resume') surprises.jump(room.state.clock.pos)
    if (room.state.clock.playing) history.save(room.state)
    publish()
  }
  return outcome
}
// Timers stop while the PC sleeps, but the clock does not. After waking, any of them can run
// first, so everything that reads the movie position asks here before.
let awake = Date.now()
function wake(now = Date.now()) {
  const since = awake
  awake = now
  if (now - since < 8000) return
  journal.note('pc was asleep')
  if (room.slept(since)) publish()
}
function followMovie() {
  wake()
  const c = room.state.clock
  if (c.started) surprises.advance(position(c, Date.now()))
}
setInterval(() => {
  followMovie()
  const { state } = room
  const guests = state.people
    .filter((p) => !isHost(p))
    .map((p) => ({ id: p.id, online: p.online, ready: active(state, p) }))
  surprises.pump(guests, (gift, done) => {
    const socket = sockets.get(gift.to[0])
    if (!socket) return done(false)
    socket.timeout(5000).emit('gift', gift, (err: unknown, shown?: boolean) => {
      // A hidden page declines at once, so the host can still cancel between offers.
      const ok = !err && shown !== false
      done(ok)
      if (ok) tellGifts()
    })
  })
  if (room.tick()) publish()
}, 300).unref()
// Forgets people who have been gone for a long time, so the list stays true.
setInterval(() => {
  const old = Date.now() - 1800000
  for (const m of access.list()) {
    if (m.status === 'waiting' && m.since < Date.now() - 60000) access.forget(m)
    else if (m.status === 'in' && !isHost(m) && !sockets.has(m.id) && m.since < old)
      dismiss(m, 'replaced')
    else continue
    publish()
  }
}, 15000).unref()

// The movie picked on this PC. Its place on the disk never leaves this process.
const localSource = () =>
  film && room.state.film?.source === 'pc'
    ? {
        url: desk + '/film/' + film.token,
        movie: {
          bytes: film.bytes,
          sample: film.sample,
          duration: film.duration,
        },
      }
    : null
function tellSource() {
  const pc = access.bySeat('pc')
  if (pc) sockets.get(pc.id)?.emit('source', localSource())
}
function useFilm(next?: Film) {
  // Permission to send counts for one movie only.
  stopSharing()
  history.save(room.state)
  const old = film
  film = next
  filmStatus = 'ok'
  shownLink = ''
  const saved = next ? history.titleOf(next) : ''
  // Places saved by an older UsFlix still have the name of the file.
  shownTitle = next ? (saved !== next.named && saved) || next.suggested : ''
  room.setFilm(next && next.duration ? describe(next) : null)
  tellSource()
  publish()
  void old?.close()
}
let shownTitle = '',
  // Belongs to one movie, like the permission to send it.
  shownLink = ''
const describe = (f: Film) => ({
  ...{
    version: f.version,
    bytes: f.bytes,
    sample: f.sample,
    duration: f.duration,
  },
  ...{ title: shownTitle, source: 'pc' as const },
  ...(shownLink ? { link: shownLink } : {}),
})
setInterval(async () => {
  const mine = film
  if (!mine) return
  const now = await mine.check().catch(() => 'missing' as const)
  if (mine !== film) return
  if (now !== 'ok' && filmStatus === 'ok') journal.note('movie file unavailable')
  filmStatus = now
}, 3000).unref()

function stopSharing() {
  share.stop()
  room.state.settings.share = false
}
function endRoom() {
  stopSharing()
  call.end()
  engine.stop()
  history.save(room.state)
  journal.note('room ended')
  traffic.save()
  for (const m of access.list()) dismiss(m, 'ended')
  online.close('Room ended. The link, PIN and messages were cleared.')
  room = new Room()
  extras = newExtras()
  access = new Access()
  void film?.close()
  film = undefined
  shownTitle = shownLink = ''
  clips.clear()
  chat.clear()
  surprises.expire()
}
consoleApp.use((req, res, next) => {
  // Another website open on this PC may not read or press anything here. The room page on this
  // PC is allowed one thing, the movie, and needs its secret address for that.
  const site = req.headers['sec-fetch-site']
  const foreign =
    !!site &&
    !['same-origin', 'none'].includes(String(site)) &&
    !req.path.startsWith('/film/') &&
    req.path !== '/'
  if (
    req.headers.host !== desk.slice(7) ||
    foreign ||
    (!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== desk)
  )
    return res.sendStatus(403)
  next()
})
consoleApp.get('/health', (_, res) => res.json({ app: 'usflix' }))
consoleApp.get('/film/:token', (req, res) => {
  if (!film || req.params.token !== film.token) return res.sendStatus(404)
  // The room page has another port, which Chrome treats as another site. The secret address decides.
  res.set('Cross-Origin-Resource-Policy', 'cross-origin')
  return film.serve(req, res)
})
const qr = (link: string) => (link ? QRCode.toDataURL(link, { margin: 2, width: 264 }) : '')
consoleApp.get('/room', async (_, res: Response) => {
  await gifs.scan()
  // Everything below is read in one go. A pause in between could pair a new address
  // with a link that was just replaced.
  const now = Date.now(),
    base = online.remote || local,
    pairing = access.pairing('phone', now),
    { state } = room
  const link = base + '/#' + access.invite.token,
    phone = pairing ? base + '/#' + HOST_LINK + pairing.token : ''
  const view: DeskView = {
    app: owned,
    ...{
      version,
      remote: online.remote,
      running: online.running,
      status: online.status,
    },
    ...{ key: !!ngrokKey, picker: canPick(), hostName, now },
    invite: { link, qr: '', expires: access.invite.expires },
    ...{
      pin: access.pin,
      locked: access.locked,
      approval: access.approval,
      guarded: access.guarded,
    },
    waiting: access
      .list()
      .filter((m) => m.status === 'waiting')
      .map(({ id, name }) => ({ id, name })),
    phone: pairing ? { link: phone, qr: '', expires: pairing.expires } : null,
    film: film
      ? {
          ...{
            version: film.version,
            bytes: film.bytes,
            sample: film.sample,
            duration: film.duration,
          },
          ...{
            title: shownTitle,
            link: shownLink,
            source: 'pc',
            suggested: film.suggested,
            status: filmStatus,
          },
          ...{
            video: film.video,
            audio: film.audio,
            width: film.width,
            height: film.height,
          },
          ...{ problem: film.problem, url: '/film/' + film.token },
        }
      : null,
    ...{
      people: state.people,
      clock: { ...state.clock },
      reason: state.reason,
      resume: state.resume,
    },
    settings: { ...state.settings },
    share: {
      ...{ available: hasHelper(), on: share.on, problem: share.problem },
      ...{ limit: share.limit, atOnce: share.atOnce, reserved: share.reserved },
      copies: share.copies((id) => room.find(id)?.name),
    },
    call: call.people,
    struggling: room.state.clock.started
      ? room.state.people.filter((p) => (health.get(p.id)?.late ?? 0) >= STUTTER).map((p) => p.id)
      : [],
    extras: { used: extras.used, full: extras.full },
    ...{ traffic: traffic.view(), unsaved: disk.failing },
    places: history.places(),
    gifs: { ready: gifs.ids.length, skipped: gifs.skipped.slice(0, 5) },
  }
  // Drawn only for links that a phone can open.
  if (online.remote) {
    view.invite.qr = await qr(link)
    if (view.phone) view.phone.qr = await qr(phone)
  }
  res.json(view)
})
const json = express.json({ limit: 4096 })
const problem = (res: Response, error: string, code = 400) => res.status(code).json({ error })
async function openFilm(res: Response, path: string) {
  try {
    useFilm(await Film.open(path))
    res.json({ picked: true })
  } catch (err: any) {
    problem(res, String(err?.code ?? 'failed'))
  }
}
consoleApp.post('/film/pick', async (_, res) => {
  try {
    const picked = await pickMovie()
    if (!picked) return res.json({ picked: false })
    await openFilm(res, picked.path)
  } catch (err: any) {
    problem(res, String(err?.code ?? 'failed'), err?.code === 'busy' ? 409 : 501)
  }
})
consoleApp.post('/film/path', express.json({ limit: 70000 }), async (req, res) => {
  const path = typeof req.body?.path === 'string' ? req.body.path.trim().replace(/^"(.*)"$/, '$1') : ''
  if (!path) return problem(res, 'missing')
  await openFilm(res, path)
})
consoleApp.post('/film/title', json, (req, res) => {
  const { title } = req.body ?? {}
  if (typeof title !== 'string' || title.length > 100) return problem(res, 'invalid')
  shownTitle = title.trim()
  if (room.state.film) room.state.film.title = shownTitle
  publish()
  res.sendStatus(204)
})
consoleApp.post('/film/link', json, (req, res) => {
  const wish = req.body?.link === '' ? { link: '' } : readLink(req.body?.link)
  if ('error' in wish) return problem(res, wish.error)
  if (!film || !room.state.film) return problem(res, 'stale', 409)
  shownLink = wish.link
  room.setFilm(describe(film))
  publish()
  res.sendStatus(204)
})
consoleApp.post('/film/measure', json, (req, res) => {
  const { version, duration } = req.body ?? {}
  if (!film || film.version !== version) return problem(res, 'stale', 409)
  if (!Number.isFinite(duration) || duration <= 0 || duration > 86400) return problem(res, 'invalid')
  // What the file itself says is more reliable than the preview.
  if (!film.duration) {
    film.duration = duration
    room.setFilm(describe(film))
    tellSource()
    publish()
  }
  res.sendStatus(204)
})
consoleApp.post('/film/remove', (_, res) => {
  useFilm()
  res.sendStatus(204)
})
consoleApp.post('/name', json, (req, res) => {
  const name = cleanName(req.body?.name)
  if (!name) return problem(res, 'invalid')
  hostName = name
  history.rename(name)
  for (const m of access.list()) {
    if (!isHost(m)) continue
    m.name = name
    const p = room.find(m.id)
    if (p) p.name = name
  }
  publish()
  res.sendStatus(204)
})
consoleApp.post('/settings', json, (req, res) => {
  const { control, approval, locked, call: calls, extras: more } = req.body ?? {}
  if (
    (control !== undefined && control !== 'everyone' && control !== 'host') ||
    [approval, locked, calls, more].some((v) => v !== undefined && typeof v !== 'boolean')
  )
    return problem(res, 'invalid')
  if (control) room.state.settings.control = control
  if (approval !== undefined) access.approval = approval
  if (locked !== undefined) access.locked = locked
  if (calls !== undefined) room.state.settings.call = calls
  if (calls === false) call.end()
  if (more !== undefined) {
    extras.turn(more)
    room.state.settings.extras = more
  }
  publish()
  res.sendStatus(204)
})
consoleApp.post('/traffic', json, (req, res) => {
  const { budget } = req.body ?? {}
  if (!budgets.includes(budget)) return problem(res, 'invalid')
  traffic.tune(budget)
  res.sendStatus(204)
})
// Made only when the host asks, and sent nowhere. People are numbered, and movies are not named.
consoleApp.get('/diagnostics', (_, res) => {
  const { people, clock, settings } = room.state,
    number = (id: string) => 'person ' + (people.findIndex((p) => p.id === id) + 1),
    now = Date.now()
  res.json({
    ...{ made: new Date(now).toISOString(), version, protocol: PROTOCOL },
    machine: journal.machine(),
    ngrok: { open: !!online.remote, connecting: online.running && !online.remote },
    traffic: traffic.view(now),
    movie: film
      ? {
          ...{ megabytes: Math.round(film.bytes / 1e6), minutes: Math.round(film.duration / 60) },
          ...{ video: film.video, audio: film.audio, width: film.width, height: film.height },
          ...{ problem: film.problem, file: filmStatus },
        }
      : null,
    room: { playing: clock.playing, speed: clock.speed, changes: clock.rev, settings },
    people: people.map((p) => ({
      ...{ who: number(p.id), seat: p.seat, online: p.online, away: p.away, ready: p.ready },
      connection: sockets.get(p.id)?.conn.transport.name ?? null,
      ...(health.get(p.id) ?? {}),
    })),
    sending: {
      ...{ on: share.on, limit: share.limit, reserved: share.reserved, waiting: share.waiting },
      to: share.routes().map(({ id, ...rest }) => ({ who: number(id), ...rest })),
    },
    call: call.report().map(({ id, ...rest }) => ({ who: number(id), ...rest })),
    events: journal.list(),
  })
})
consoleApp.post('/share', json, (req, res) => {
  const { on, limit = share.limit, atOnce = share.atOnce } = req.body ?? {}
  if (
    (on !== undefined && typeof on !== 'boolean') ||
    !speedLimits.includes(limit) ||
    !Number.isInteger(atOnce) ||
    atOnce < 1 ||
    atOnce > MOST_AT_ONCE
  )
    return problem(res, 'invalid')
  if (on && (!film || !room.state.film || !hasHelper())) return problem(res, 'unready', 409)
  share.tune(limit, atOnce)
  if (on) share.start(film!)
  else if (on === false) stopSharing()
  room.state.settings.share = share.on
  publish()
  res.sendStatus(204)
})
consoleApp.post('/invite', (_, res) => {
  access.renewInvite()
  res.sendStatus(204)
})
consoleApp.post('/pin', (_, res) => {
  access.renewPin()
  res.sendStatus(204)
})
consoleApp.post('/people/:id/:what', (req, res) => {
  const member = access.byId(String(req.params.id)),
    { what } = req.params
  if (!member || member.status === 'refused') return problem(res, 'gone', 409)
  if (what === 'admit') {
    if (member.status === 'waiting') {
      if (!hasRoom()) return problem(res, 'full', 409)
      admit(member)
    }
  } else if (what === 'refuse' && member.status === 'waiting') access.refuse(member)
  else if (what === 'remove' && member.status === 'in') {
    dismiss(member, isHost(member) ? 'replaced' : 'removed')
    publish()
  } else return problem(res, 'invalid')
  res.sendStatus(204)
})
consoleApp.post('/pc', json, (req, res) => {
  res.json({
    link: local + '/#' + HOST_LINK + access.pair('pc', req.body?.remote === true),
  })
})
consoleApp.post('/pc/open', (_, res) => {
  const link = local + '/#' + HOST_LINK + access.pair('pc', false)
  if (owned) tell({ ev: 'open', text: link })
  else openBrowser(link)
  res.sendStatus(204)
})
consoleApp.post('/gifs/open', (_, res) => {
  mkdirSync(places.gifs, { recursive: true })
  if (owned) tell({ ev: 'gifs' })
  else openFolder(resolve(places.gifs))
  res.sendStatus(204)
})
consoleApp.post('/bring', express.json({ limit: 70000 }), (req, res) => {
  const { path, key: withKey } = req.body ?? {}
  if (typeof path !== 'string' || !path.trim() || typeof withKey !== 'boolean')
    return problem(res, 'missing')
  if (room.state.clock.started || online.running) return problem(res, 'playing', 409)
  const from = path.trim().replace(/^"(.*)"$/, '$1')
  try {
    traffic.save()
    const brought = bring(from, { history, surprises, ...places })
    traffic.refresh()
    hostName = history.name() || hostName
    if (withKey && !ngrokKey) {
      const old = readOldKey(join(oldFolder(from), 'data', 'ngrok.key'))
      if (old) {
        saveKey(old)
        ngrokKey = old
        brought.key = true
      }
    }
    publish()
    res.json(brought)
  } catch (err) {
    problem(res, err instanceof BringError ? err.code : 'failed')
  }
})
consoleApp.post('/phone', (_, res) => {
  access.pair('phone')
  res.sendStatus(204)
})
consoleApp.post('/command', json, (req, res) => {
  res.json(act(null, { ...req.body, film: room.state.film?.version }))
})
consoleApp.post('/places/clear', (_, res) => {
  if (room.state.clock.started) return problem(res, 'playing', 409)
  history.clear()
  publish()
  res.sendStatus(204)
})
consoleApp.post('/places/:id/remove', (req, res) => {
  history.remove(String(req.params.id))
  publish()
  res.sendStatus(204)
})
consoleApp.post('/key', json, (req, res) => {
  // The ngrok website shows the key inside a command, so accept a copy of either.
  const text =
    typeof req.body?.key === 'string'
      ? req.body.key.trim().replace(/^ngrok config add-authtoken\s+/, '')
      : null
  if (text === null || (text && !looksLikeKey(text))) return problem(res, 'invalid')
  if (online.running) return problem(res, 'running', 409)
  saveKey(text)
  ngrokKey = text
  // An old complaint about the key no longer applies.
  online.status = ''
  res.sendStatus(204)
})
consoleApp.post('/action/:cmd', (req, res) => {
  const action = req.params.cmd
  if (action === 'connect') {
    if (!ngrokKey) return problem(res, 'key', 409)
    void online.connect(ngrokKey)
  } else if (action === 'end') endRoom()
  else if (action === 'quit') quit()
  else return problem(res, 'invalid')
  res.sendStatus(204)
})
function quit() {
  endRoom()
  setTimeout(() => process.exit(0), 400)
}
consoleApp.use(express.static(inside('dist/desk')))
// Without these, Express answers with a stack trace that names folders on this PC.
for (const site of [app, consoleApp])
  site.use((err: any, _req: express.Request, res: Response, _next: express.NextFunction) => {
    if (res.headersSent) return res.destroy()
    const code = Number(err?.status)
    res.sendStatus(code >= 400 && code < 500 ? code : 500)
  })
console.log('UsFlix is running. Dashboard   ' + desk)
console.log('Keep this window open during the movie. End the room on the dashboard when finished.')
if (process.argv.includes('--open')) openBrowser(desk)
tell({ ev: 'ready', desk, room: local })
obey(
  (wish) => {
    // The link is of use to others only while the room is open.
    if (wish === 'link')
      tell({ ev: 'link', text: online.remote && online.remote + '/#' + access.invite.token })
    else if (wish === 'pin') tell({ ev: 'pin', text: online.remote && access.pin })
    else if (wish === 'pause') {
      stopSharing()
      publish()
    } else if (wish === 'end') endRoom()
    else quit()
  },
  () => ({
    open: online.running,
    people: room.state.people.filter((p) => p.online).length,
    copies: share.routes().filter((r) => r.connected).length,
    sharing: share.on,
    watching: room.state.clock.playing,
  }),
)
// The public address lives inside this process, so it closes with it, even after a crash.
process.on('exit', () => {
  history.save(room.state)
  traffic.save()
  history.close()
})
// Closing the window arrives as SIGHUP, and Ctrl+Break as SIGBREAK.
const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP']
if (process.platform === 'win32') signals.push('SIGBREAK')
for (const signal of signals) process.on(signal, () => process.exit(0))
