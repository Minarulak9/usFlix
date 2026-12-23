import express, { type Response } from 'express'
import { createServer, type IncomingMessage } from 'node:http'
import { randomBytes } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import QRCode from 'qrcode'
import { Server, type Socket } from 'socket.io'
import { Room } from './timeline.js'
import { History } from './history.js'
import { Chat, bucket } from './chat.js'
import { Gifs } from './gifs.js'
import { Surprises } from './surprises.js'
import { reach } from './reach.js'
import { alreadyRunning, bind, openBrowser } from './startup.js'
import {
  roles,
  emojis,
  ready,
  position,
  type Role,
  type Note,
  type Receipt,
  type Reaction,
  type Closing,
} from '../shared/room.js'

const port = Number(process.env.ROOM_PORT || 4171),
  admin = Number(process.env.DESK_PORT || 4170)
const local = 'http://127.0.0.1:' + port,
  desk = 'http://127.0.0.1:' + admin
const key = () => randomBytes(32).toString('hex')
const ticket = () => ({
  invite: key(),
  used: '',
  expires: Date.now() + 3600000,
  session: '',
  socket: null as Socket | null,
})
const access = { host: ticket(), guest: ticket() }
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
const history = new History(process.env.USFLIX_DB)
let room = new Room(),
  remote = '',
  tunnel: ChildProcess | undefined,
  status = ''
const clips = new Map<string, { meta: Note; bytes: Buffer }>()
const gifs = new Gifs(process.env.USFLIX_GIFS)
const chat = new Chat(gifs.has)
const surprises: Surprises = new Surprises(history.db, process.env.USFLIX_SURPRISES, () => tellHost())
// Addressed to the host's own connection. Nothing about plans is ever broadcast.
function tellHost() {
  access.host.socket?.emit('surprises', surprises.list())
}
const notes = () => [...clips.values()].map((v) => v.meta)
function allowed(req: IncomingMessage) {
  const origin = req.headers.origin
  const from = origin || (req.headers.host === local.slice(7) ? local : 'https://' + req.headers.host)
  return (
    (from === local || (!!remote && from === remote)) &&
    (req.headers.host === local.slice(7) || (!!remote && req.headers.host === remote.slice(8)))
  )
}
function who(req: IncomingMessage) {
  const session = req.headers.cookie?.match(/(?:^|;\s*)usflix=([a-f0-9]{64})(?:;|$)/)?.[1]
  return roles.find((r) => access[r].session === session)
}
for (const site of [app, consoleApp]) {
  site.disable('x-powered-by')
  site.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' wss: ws:",
    })
    next()
  })
}
// Lets this server recognise itself through the public address. It reveals nothing.
const proof = key()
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
  if (!state.clock.started) state.resume = history.read(state)
  else if (!state.clock.playing) history.save(state)
  io.emit('state', state)
}
setInterval(() => {
  if (room.state.clock.playing) history.save(room.state)
}, 5000).unref()
app.post('/api/join', express.json({ limit: 512 }), (req, res) => {
  const role = roles.find(
    (r) => access[r].invite && access[r].invite === req.body?.invite && access[r].expires > Date.now(),
  )
  if (!role) {
    // Tapping the same invitation again returns to the seat it already opened.
    const mine = who(req)
    if (mine && access[mine].used && access[mine].used === req.body?.invite)
      return res.json({ role: mine })
    return res.sendStatus(403)
  }
  if (who(req) && who(req) !== role) return res.sendStatus(409)
  const seat = access[role]
  seat.used = seat.invite
  seat.invite = ''
  seat.session = key()
  res.cookie('usflix', seat.session, {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.headers.origin !== local,
    path: '/',
  })
  res.json({ role })
})
app.get('/api/me', (req, res) => res.json({ role: who(req) || null }))
app.get('/api/notes/:id', (req, res) => {
  const item = clips.get(req.params.id)
  if (!who(req) || !item) return res.sendStatus(404)
  res.type('audio/wav').send(item.bytes)
})
app.post(
  '/api/notes',
  (req, res, next) => (who(req) ? next() : res.sendStatus(401)),
  express.raw({ type: 'audio/wav', limit: 1050000 }),
  (req, res) => {
    const role = who(req),
      b = req.body
    if (
      !role ||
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
    const meta: Note = { id: key(), role, time: Date.now() }
    clips.set(meta.id, { meta, bytes: b })
    while (clips.size > 12) clips.delete(clips.keys().next().value!)
    io.emit('notes', notes())
    res.json(meta)
  },
)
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
  res.type('image/gif').send(bytes)
})
// Guests get the same answer whether or not a surprise exists.
const hostOnly: express.RequestHandler = (req, res, next) =>
  who(req) === 'host' ? next() : res.sendStatus(404)
const answer = (res: Response, problem: string | null) =>
  problem ? res.status(problem === 'busy' ? 409 : 400).json({ error: problem }) : res.sendStatus(204)
app.post('/api/surprises', hostOnly, express.json({ limit: 16384 }), (req, res) => {
  followMovie()
  answer(
    res,
    surprises.save(req.body, {
      started: room.state.clock.started,
      position: position(room.state.clock, Date.now()),
      duration: room.duration(),
    }),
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
  const role = who(req)
  const bytes = role ? await surprises.photo(req.params.id, role === 'host') : null
  if (!bytes) return res.sendStatus(404)
  res.type('image/jpeg').send(bytes)
})
app.use(express.static('dist/site'))
io.use((s, next) => {
  const role = who(s.request)
  if (!role || access[role].socket?.connected)
    return next(new Error('This seat is already open or expired.'))
  s.data.role = role
  access[role].socket = s
  next()
})
io.on('connection', (s) => {
  const role: Role = s.data.role,
    seat = room.state.seats[role]
  // A new page has lost its File object. Keep the old fingerprint and position
  // until the viewer selects the same movie or replaces it.
  if (seat.file && s.handshake.auth?.loaded !== seat.file.sample) {
    seat.ready = false
    seat.reselect = true
    seat.checking = false
    room.hold('Choose the same movie again to resume.')
  }
  seat.online = true
  s.emit('notes', notes())
  s.emit('messages', chat.log)
  s.emit('gifts', surprises.released)
  if (role === 'host') tellHost()
  publish()
  let allowance = 60,
    window = Date.now()
  // Conversation has its own limits so tapping hearts cannot crowd out a pause.
  const mayChat = bucket(20),
    mayReact = bucket(20)
  s.use(([event], next) => {
    if (event === 'chat' || event === 'react') {
      if (access[role].socket === s) next()
      return
    }
    if (Date.now() - window > 5000) {
      allowance = 60
      window = Date.now()
    }
    if (--allowance >= 0 && access[role].socket === s) next()
  })
  s.on('time', (ack) => {
    if (typeof ack === 'function') ack(Date.now())
  })
  s.on('chat', (draft, ack) => {
    const reply = (receipt: Receipt) => {
      if (typeof ack === 'function') ack(receipt)
    }
    if (!mayChat()) return reply({ error: 'busy' })
    const result = chat.add(role, draft)
    if (!result) return reply({ error: 'invalid' })
    if (result.fresh) io.emit('message', result.message)
    reply({ message: result.message })
  })
  s.on('react', (emoji) => {
    if (!emojis.includes(emoji) || !mayReact()) return
    const reaction: Reaction = { role, emoji }
    s.broadcast.emit('reaction', reaction)
  })
  s.on('checking', (checking) => {
    if (typeof checking !== 'boolean') return
    seat.checking = checking
    seat.ready = false
    seat.reselect = !!seat.file
    if (room.state.clock.playing) room.hold('Waiting for a file.')
    publish()
  })
  s.on('file', (file) => {
    history.save(room.state)
    if (room.setFile(role, file)) publish()
  })
  s.on('ready', (value) => {
    if (typeof value !== 'boolean' || !seat.file || seat.checking || seat.reselect) return
    seat.ready = value
    if (!value) room.hold('Check playback on both phones.')
    else if (ready(room.state)) room.state.reason = ''
    publish()
  })
  s.on('command', (cmd) => {
    // Release what is already due before the position moves.
    followMovie()
    if (room.command(role, cmd)) {
      if (cmd.action === 'seek' || cmd.action === 'resume') surprises.jump(room.state.clock.pos)
      if (room.state.clock.playing) history.save(room.state)
      publish()
    } else s.emit('state', room.state)
  })
  s.on('disconnect', () => {
    if (access[role].socket !== s) return
    access[role].socket = null
    seat.online = false
    publish()
    const prior = room
    setTimeout(() => {
      if (room === prior && !seat.online && room.state.seats[role] === seat) {
        seat.ready = false
        room.hold('Connection lost. Wait for both phones to be ready.')
        publish()
      }
    }, 3000).unref()
  })
})
function followMovie() {
  const c = room.state.clock
  if (c.started) surprises.advance(position(c, Date.now()))
}
setInterval(() => {
  const c = room.state.clock
  followMovie()
  surprises.pump({ online: room.state.seats.guest.online, ready: ready(room.state) }, (gift, done) => {
    const guest = access.guest.socket
    if (!guest) return done(false)
    guest.timeout(5000).emit('gift', gift, (err: unknown, shown?: boolean) => {
      // A hidden page declines at once, so the host can still cancel between offers.
      const ok = !err && shown !== false
      done(ok)
      if (ok) io.emit('gifts', surprises.released)
    })
  })
  if (c.playing && position(c, Date.now()) >= room.duration()) {
    room.hold('Movie finished')
    publish()
  }
}, 300).unref()

function invalidate(r: Role, reason: Closing) {
  const old = access[r]
  access[r] = ticket()
  old.socket?.emit('closed', reason)
  old.socket?.disconnect(true)
  room.state.seats[r] = { online: false, ready: false, file: null }
}
function reset(reason: Closing, keepDetails = false) {
  history.save(room.state)
  const info = room.state.details
  for (const r of roles) invalidate(r, reason)
  room = new Room()
  if (keepDetails) room.state.details = info
  clips.clear()
  chat.clear()
  surprises.expire()
}
function stopTunnel() {
  const current = tunnel
  tunnel = undefined
  remote = ''
  current?.kill()
}
function endRoom() {
  stopTunnel()
  reset('ended')
  status = 'Room ended. Links, messages and delivered surprises were cleared.'
}
// Cloudflare can publish an address minutes after accepting the tunnel. A new tunnel starts
// that wait again, so keep the first one for a good while.
const TRIES = 2,
  PATIENCE = Number(process.env.USFLIX_PATIENCE) || 6 * 60000
function startTunnel(attempt = 1) {
  if (tunnel) return
  status =
    attempt === 1 ? 'Connecting to Cloudflare…' : 'The first address never worked. Trying a new one…'
  const args = ['tunnel', '--no-autoupdate', '--url', local]
  // Some networks handle the default connection badly, so later tries use the other kind.
  if (attempt > 1) args.push('--protocol', 'http2')
  const stand = process.env.USFLIX_TUNNEL
  const program = existsSync('data/cloudflared.exe') ? './data/cloudflared.exe' : 'cloudflared'
  const child = (tunnel = spawn(stand ? process.execPath : program, stand ? [stand, ...args] : args, {
    windowsHide: true,
  }))
  let output = '',
    address = '',
    verifying = false
  const current = () => child === tunnel && !remote
  function open(note = '') {
    if (!current()) return
    reset('moved', true)
    remote = address
    status = note
  }
  async function verify() {
    if (verifying || !current()) return
    verifying = true
    const began = Date.now(),
      end = began + PATIENCE
    const report = () => {
      const s = Math.round((Date.now() - began) / 1000)
      status =
        (attempt === 1
          ? 'Connected. '
          : 'The first address never worked, so UsFlix is trying a new one. ') +
        'Checking that phones can open the address… ' +
        Math.floor(s / 60) +
        ':' +
        String(s % 60).padStart(2, '0') +
        (s >= 20 ? '. Cloudflare can take several minutes. Leave this open.' : '')
    }
    report()
    let result = await reach(address.slice(8), proof)
    while (current() && result !== 'works' && Date.now() < end) {
      await new Promise((next) => setTimeout(next, Date.now() - began < 60000 ? 2000 : 5000))
      if (!current()) return
      report()
      result = await reach(address.slice(8), proof)
    }
    if (!current()) return
    if (result === 'works') return open()
    if (result === 'unknown')
      return open(
        'This network did not let UsFlix test the address. Try it on your phone before sharing.',
      )
    if (attempt < TRIES) {
      stopTunnel()
      return startTunnel(attempt + 1)
    }
    fail(
      'Cloudflare connected but its addresses do not work right now. Wait a few minutes or try another internet connection, then connect again.',
    )
  }
  function check(chunk: Buffer) {
    if (!current() || verifying) return
    output = (output + chunk.toString()).slice(-8192)
    const link = output.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com\b/i)?.[0]
    if (link && !address) {
      address = link
      // Normally the next lines confirm the connection. Do not wait forever if they change.
      setTimeout(verify, 15000).unref()
    }
    if (address && /Registered tunnel connection/i.test(output)) void verify()
  }
  child.stderr.on('data', check)
  child.stdout.on('data', check)
  function fail(problem: string) {
    if (child !== tunnel) return
    const live = !!remote
    stopTunnel()
    if (live) reset('ended', true)
    status = live
      ? 'The connection to Cloudflare stopped. Your position and unsent surprises are saved. Connect phones again and share the new links.'
      : problem
  }
  child.on('error', (err: NodeJS.ErrnoException) =>
    fail(
      err.code === 'ENOENT'
        ? 'Cloudflared is not installed. Run tools\\install-tunnel.ps1 once, then connect again.'
        : 'Could not start cloudflared. Run tools\\install-tunnel.ps1, then connect again.',
    ),
  )
  child.on('exit', () => fail('Cloudflare refused the connection. Check the internet and try again.'))
  setTimeout(() => {
    if (!address) fail('Cloudflare did not answer in 45 seconds. Check the internet and try again.')
  }, 45000).unref()
}
consoleApp.use((req, res, next) => {
  if (req.headers.host !== desk.slice(7) || (req.method !== 'GET' && req.headers.origin !== desk))
    return res.sendStatus(403)
  next()
})
consoleApp.get('/health', (_, res) => res.json({ app: 'usflix' }))
consoleApp.get('/', (_, res) => res.sendFile('desk.html', { root: 'server' }))
consoleApp.get('/desk.js', (_, res) => res.sendFile('desk.js', { root: 'server' }))
consoleApp.get('/art', (_, res) => res.sendFile('UsFlix-Player.png', { root: 'design' }))
const invitation = (r: Role) =>
  access[r].session ? 'joined' : Date.now() < access[r].expires ? 'open' : 'expired'
consoleApp.get('/room', async (_, res: Response) => {
  await gifs.scan()
  // Everything below is read in one go. A pause in between could pair a new address
  // with links that were just cancelled.
  const base = remote || local
  const link = (r: Role) =>
    access[r].invite && Date.now() < access[r].expires ? base + '/#' + access[r].invite : ''
  const host = link('host')
  const view = {
    remote,
    host,
    guest: link('guest'),
    status,
    running: !!tunnel,
    invites: { host: invitation('host'), guest: invitation('guest') },
    seats: room.state.seats,
    details: room.state.details,
    gifs: { ready: gifs.ids.length, skipped: gifs.skipped.slice(0, 5) },
  }
  const qr = host && remote ? await QRCode.toDataURL(host, { margin: 2, width: 232 }) : ''
  res.json({ ...view, qr })
})
consoleApp.post('/details', express.json({ limit: 4096 }), (req, res) => {
  const { title, download } = req.body ?? {}
  if (
    typeof title !== 'string' ||
    title.length > 100 ||
    typeof download !== 'string' ||
    download.length > 2048
  )
    return res.sendStatus(400)
  let safe = ''
  if (download.trim()) {
    try {
      const url = new URL(download.trim())
      if (url.protocol !== 'https:' || url.username || url.password) return res.sendStatus(400)
      safe = url.href
    } catch {
      return res.sendStatus(400)
    }
  }
  room.state.details = { title: title.trim(), download: safe }
  publish()
  res.sendStatus(204)
})
consoleApp.post('/action/:cmd', (req, res) => {
  const action = req.params.cmd
  if (action === 'connect') startTunnel()
  else if (action === 'clear') {
    if (room.state.clock.started) return res.sendStatus(409)
    history.clear()
    publish()
  } else if (action === 'end') endRoom()
  else if (action === 'quit') {
    endRoom()
    setTimeout(() => process.exit(0), 400)
  } else if (action === 'guest' || action === 'host') {
    // Nobody has joined with this link, so there is nothing to clear.
    if (!access[action].session) {
      access[action] = ticket()
      return res.sendStatus(204)
    }
    room.hold('Waiting for a new viewer.')
    history.save(room.state)
    invalidate(action, 'replaced')
    clips.clear()
    chat.clear()
    io.emit('notes', [])
    io.emit('messages', chat.log)
    if (action === 'guest') surprises.newGuest()
    io.emit('gifts', surprises.released)
    publish()
  } else return res.sendStatus(400)
  res.sendStatus(204)
})
// Without these, Express answers with a stack trace that names folders on this PC.
for (const site of [app, consoleApp])
  site.use((err: any, _req: express.Request, res: Response, _next: express.NextFunction) => {
    if (res.headersSent) return res.destroy()
    const code = Number(err?.status)
    res.sendStatus(code >= 400 && code < 500 ? code : 500)
  })
console.log('UsFlix is running. Dashboard   ' + desk)
console.log('Keep this window open during the movie. Use Close UsFlix on the dashboard when finished.')
if (process.argv.includes('--open')) openBrowser(desk)
process.on('exit', () => {
  stopTunnel()
  history.save(room.state)
  history.close()
})
// Closing the window arrives as SIGHUP, and Ctrl+Break as SIGBREAK.
const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP']
if (process.platform === 'win32') signals.push('SIGBREAK')
for (const signal of signals) process.on(signal, () => process.exit(0))
