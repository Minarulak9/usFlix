// The Phase 1 device lab. It is separate from the app and shares nothing with a movie night.
//   node lab/server.ts <movie.mp4> [--public] [--limit=<megabits per second>]
import express, { type NextFunction, type Request, type Response } from 'express'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { parseArgs } from 'node:util'
import QRCode from 'qrcode'
import { explain, openAddress, readKey } from '../server/address.ts'
import { HelperError, startHelper } from './helper.ts'
import type { Answer, Movie } from './shared/api.ts'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { public: { type: 'boolean' }, limit: { type: 'string' } },
})
const port = Number(process.env.LAB_PORT || 4190),
  local = 'http://127.0.0.1:' + port,
  results = process.env.LAB_RESULTS || 'data/lab/results',
  limit = Number(values.limit ?? 0)
if (!positionals[0] || !(limit >= 0)) {
  console.error('Usage: node lab/server.ts <movie.mp4> [--public] [--limit=<megabits per second>]')
  process.exit(1)
}
// Everyone who opens the link holds this. It never appears in a request address.
const key = Buffer.from(process.env.LAB_KEY || randomBytes(24).toString('hex'))
let remote = ''

const helper = startHelper(process.env.USFLIX_HELPER || 'data/lab/bin/usflix-helper.exe', (e) => {
  if (e.ev === 'progress' || e.ev === 'ready') return
  const { ev, peer, ...facts } = e
  console.log(ev, peer?.slice(0, 6) ?? '', JSON.stringify(facts))
})
void helper.exited.then((code) => {
  console.error('The helper stopped (' + code + ').')
  process.exit(1)
})
const movie: Movie = {
  title: 'Test movie',
  size: await helper.share('movie', positionals[0]).catch((err) => {
    console.error('That movie cannot be opened (' + err.code + ').')
    process.exit(1)
  }),
}
if (limit) await helper.limit((limit * 1_000_000) / 8)

const app = express().disable('x-powered-by')
app.use((_, res, next) => {
  res.set({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy':
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; img-src 'self' data:; media-src 'self' blob:; worker-src 'self'; style-src 'self' 'unsafe-inline'",
  })
  next()
})
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin,
    given = Buffer.from(String(req.headers['x-lab-key'] ?? ''))
  if (origin && origin !== local && origin !== remote) return res.sendStatus(403)
  if (req.method !== 'GET' && !origin) return res.sendStatus(403)
  if (given.length !== key.length || !timingSafeEqual(given, key)) return res.sendStatus(401)
  next()
})
const body = express.json({ limit: 65536 })
app.get('/api/movie', (_, res) => res.json(movie))
app.post('/api/connect', body, async (req, res) => {
  const { kind, sdp } = req.body ?? {}
  if ((kind !== 'movie' && kind !== 'call') || typeof sdp !== 'string') return res.sendStatus(400)
  const peer = randomBytes(16).toString('hex')
  try {
    const answer: Answer = { peer, sdp: await helper.answer(peer, kind, 'movie', sdp) }
    res.json(answer)
  } catch (err) {
    const code = err instanceof HelperError ? err.code : 'failed'
    res.status(code === 'busy' ? 503 : 400).json({ code })
  }
})
app.post('/api/result', body, (req, res) => {
  if (req.body?.version !== 1) return res.sendStatus(400)
  mkdirSync(results, { recursive: true })
  const name = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomBytes(3).toString('hex')
  writeFileSync(results + '/' + name + '.json', JSON.stringify(req.body, null, 2))
  console.log('Saved a result: ' + results + '/' + name + '.json')
  res.sendStatus(204)
})
app.use(express.static('data/lab/site'))
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return res.destroy()
  res.sendStatus(err?.status >= 400 && err.status < 500 ? err.status : 500)
})

createServer(app).listen(port, '127.0.0.1', async () => {
  console.log('On this PC: ' + local + '/#' + key)
  if (!values.public) return
  const token = readKey()
  if (!token) return console.error('No ngrok key is saved. Add it on the UsFlix dashboard first.')
  try {
    remote = await openAddress('127.0.0.1:' + port, token, () =>
      console.log('The public address was interrupted.'),
    ).url
    const link = remote + '/#' + key
    console.log('On a phone: ' + link + '\n' + (await QRCode.toString(link, { type: 'terminal', small: true })))
  } catch (err) {
    console.error(explain(err))
  }
})
