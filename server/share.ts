import { randomBytes } from 'node:crypto'
import type { Engine, Event } from './helper.ts'
import type { Copy } from '../shared/desk.ts'
import type { Caller } from '../shared/room.ts'

type Movie = { path: string; bytes: number }
type Route = NonNullable<Event['route']>
type Sending = {
  peer: string
  connected: boolean
  sent: number
  speed: number
  at: number
  route?: Route
}
export type ShareProblem = 'off' | 'wait' | 'busy' | 'failed'

export const speedLimits = [0, 5, 10, 20, 50, 100] as const
export const MOST_AT_ONCE = 7
// Somebody whose page stopped asking loses the place in the queue.
const PATIENCE = 12000
// Megabits per second that the call sends out of this PC. Everybody receives everybody else.
export const callUpload = (people: Caller[]) =>
  people.reduce((sum, p) => sum + (p.mic ? 0.05 : 0) + (p.camera ? 0.4 : 0), 0) *
  Math.max(0, people.length - 1)

// Sends the chosen movie directly to people in the room who ask for it. The room server only
// introduces the two sides. The bytes never pass through it, and never through ngrok.
export class Share {
  on = false
  problem = ''
  // Megabits per second for everybody together. Zero means no limit.
  limit = 0
  atOnce = 2
  // Megabits per second kept free for the call.
  reserved = 0
  // The fastest this PC has sent so far without a call, in megabits per second.
  private fastest = 0
  private movie = ''
  private sending = new Map<string, Sending>()
  private queue: { id: string; seen: number }[] = []
  // What each device says it already has, from 0 to 1.
  private got = new Map<string, number>()
  // Starting and stopping take a moment. They always finish in the order they were asked for.
  private work: Promise<unknown> = Promise.resolve()
  private engine: Engine
  private changed: () => void
  constructor(engine: Engine, changed: () => void) {
    this.engine = engine
    this.changed = changed
    engine.listen(this.heard, () =>
      this.fail('The part that sends the movie stopped. Turn it on again.'),
    )
  }

  start(movie: Movie) {
    if (this.on) return
    this.on = true
    this.problem = ''
    const id = (this.movie = randomBytes(8).toString('hex'))
    this.work = this.work.then(async () => {
      if (this.movie !== id) return
      try {
        const helper = this.engine.get(),
          bytes = await helper.share(id, movie.path)
        await helper.limit(this.pace())
        if (bytes !== movie.bytes) throw Error('changed')
      } catch {
        if (this.movie === id) this.fail('UsFlix could not open the movie for sending. Choose it again.')
      }
    })
  }
  // Nothing more is sent from this moment on, whatever is still running.
  stop() {
    const { movie } = this
    this.on = false
    this.movie = ''
    this.problem = ''
    for (const s of this.sending.values()) this.engine.close(s.peer)
    this.sending.clear()
    this.queue = []
    this.got.clear()
    if (movie) this.work = this.work.then(() => this.engine.helper?.unshare(movie)).catch(() => {})
  }
  private fail(problem: string) {
    if (!this.on) return
    this.stop()
    this.problem = problem
    this.changed()
  }
  tune(limit: number, atOnce: number) {
    this.limit = limit
    this.atOnce = atOnce
    this.slow()
  }
  // Voices come first. The movie gets the rest, but never less than a quarter, so a download goes on.
  reserve(mbit: number) {
    if (this.reserved === mbit) return
    this.reserved = mbit
    this.slow()
  }
  // Bytes per second for everybody together. Zero means no limit.
  private pace() {
    const most = this.limit || (this.reserved ? this.fastest * 0.8 : 0)
    if (!most) return 0
    return Math.round((Math.max(most - this.reserved, most / 4) * 1e6) / 8)
  }
  private slow() {
    if (this.on) this.work = this.work.then(() => this.engine.helper?.limit(this.pace())).catch(() => {})
  }

  // Zero means this device may start now. Otherwise it is the place in the queue.
  turn(id: string, now = Date.now()) {
    this.queue = this.queue.filter((q) => q.id === id || now - q.seen < PATIENCE)
    const mine = this.queue.find((q) => q.id === id)
    if (mine) mine.seen = now
    else this.queue.push({ id, seen: now })
    const busy = [...this.sending.keys()].filter((s) => s !== id).length,
      free = Math.max(0, this.atOnce - busy),
      place = this.queue.findIndex((q) => q.id === id)
    return place < free ? 0 : place - free + 1
  }
  async connect(id: string, sdp: string): Promise<{ sdp: string } | { error: ShareProblem }> {
    if (!this.on) return { error: 'off' }
    if (this.turn(id)) return { error: 'wait' }
    this.leave(id)
    const peer = randomBytes(16).toString('hex'),
      { movie } = this
    this.sending.set(id, { peer, connected: false, sent: 0, speed: 0, at: Date.now() })
    try {
      await this.work
      const answer = await this.engine.get().answer(peer, 'movie', movie, sdp)
      // Taken back while the two sides were being introduced.
      if (this.sending.get(id)?.peer !== peer) {
        this.engine.close(peer)
        return { error: this.on ? 'failed' : 'off' }
      }
      return { sdp: answer }
    } catch (err: any) {
      if (this.sending.get(id)?.peer === peer) this.sending.delete(id)
      return { error: !this.on ? 'off' : err?.code === 'busy' ? 'busy' : 'failed' }
    }
  }
  // This device left, was removed or starts again.
  leave(id: string) {
    const s = this.sending.get(id)
    this.sending.delete(id)
    this.queue = this.queue.filter((q) => q.id !== id)
    if (s) this.engine.close(s.peer)
  }
  forget(id: string) {
    this.leave(id)
    this.got.delete(id)
  }
  report(id: string, part: number) {
    if (this.on) this.got.set(id, part)
  }
  private heard = (e: Event) => {
    if (e.ev === 'error' && !e.peer && e.movie === this.movie)
      return this.fail(
        e.code === 'changed'
          ? 'The movie file changed while it was being sent. Choose it again.'
          : 'UsFlix could not read the movie any more. Check its drive.',
      )
    const found = e.peer && [...this.sending].find(([, s]) => s.peer === e.peer)
    if (!found) return
    const [id, s] = found
    if (e.ev === 'progress') {
      const now = Date.now(),
        seconds = Math.max(0.2, (now - s.at) / 1000)
      s.speed = (s.speed + Math.max(0, (e.sent ?? 0) - s.sent) / seconds) / 2
      s.sent = e.sent ?? 0
      s.at = now
      if (!this.reserved) {
        const all = [...this.sending.values()].reduce((sum, x) => sum + x.speed, 0)
        this.fastest = Math.max(this.fastest, (all * 8) / 1e6)
      }
    } else if (e.ev === 'state' && e.state === 'connected') {
      s.connected = true
      s.route = e.route
    } else if (e.ev === 'state' && e.state !== 'interrupted') this.sending.delete(id)
  }

  // The kind of path and nothing about where it leads.
  routes() {
    return [...this.sending].map(([id, s]) => ({
      ...{ id, connected: s.connected, mbit: Math.round((s.speed * 8) / 1e5) / 10 },
      ...{ sentMB: Math.round(s.sent / 1048576), route: s.route ?? null },
    }))
  }
  get waiting() {
    return this.queue.length
  }

  copies(names: (id: string) => string | undefined, now = Date.now()): Copy[] {
    const one = (id: string, state: Copy['state'], speed: number) => ({
      ...{ id, name: names(id) ?? '', state, speed },
      got: this.got.get(id) ?? 0,
    })
    const rows = [...this.sending].map(([id, s]) =>
      // Nothing is reported while nothing moves.
      one(id, s.connected ? 'sending' : 'connecting', now - s.at < 3000 ? s.speed : 0),
    )
    for (const q of this.queue)
      if (now - q.seen < PATIENCE && !this.sending.has(q.id)) rows.push(one(q.id, 'waiting', 0))
    for (const [id, got] of this.got)
      if (got >= 1 && !rows.some((r) => r.id === id)) rows.push(one(id, 'done', 0))
    return rows.filter((r) => r.name)
  }
}
