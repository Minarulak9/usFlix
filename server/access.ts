import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { NAME_LIMIT, type JoinProblem, type Seat } from '../shared/room.js'

const secret = () => randomBytes(32).toString('hex')
const EVENING = 12 * 3600000,
  PAIRING = 10 * 60000
const digest = (text: string) => createHash('sha256').update(text).digest()
const equal = (a: string, b: unknown) =>
  !!a && typeof b === 'string' && timingSafeEqual(digest(a), digest(b))
const freshPin = () => String(randomInt(10000)).padStart(4, '0')

export function cleanName(value: unknown) {
  if (typeof value !== 'string' || value.length > 200) return ''
  // Invisible and direction-changing characters could imitate somebody else's name.
  const text = value
    .normalize('NFC')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  return [...text].slice(0, NAME_LIMIT).join('').trim()
}

// Slows down guessing. Successful visits cost nothing.
export class Throttle {
  private sources = new Map<string, { fails: number[]; until: number; strikes: number }>()
  constructor(
    private limit = 5,
    private span = 300000,
    private max = 500,
  ) {}
  wait(source: string, now = Date.now()) {
    return Math.max(0, (this.sources.get(source)?.until ?? 0) - now)
  }
  fail(source: string, now = Date.now()) {
    const entry = this.sources.get(source) ?? {
      fails: [],
      until: 0,
      strikes: 0,
    }
    this.sources.delete(source)
    this.sources.set(source, entry)
    entry.fails = [...entry.fails.filter((t) => now - t < this.span), now]
    if (entry.fails.length >= this.limit) {
      entry.fails = []
      // 30 seconds, then 1, 2, 4 and at most 8 minutes.
      entry.until = now + 30000 * 2 ** Math.min(entry.strikes++, 4)
    }
    while (this.sources.size > this.max) this.sources.delete(this.sources.keys().next().value!)
  }
  clear() {
    this.sources.clear()
  }
}

export type Member = {
  id: string
  name: string
  seat: Seat
  remote: boolean
  session: string
  status: 'in' | 'waiting' | 'refused'
  since: number
}
type Pairing = { token: string; expires: number; remote: boolean }

// Who may enter. Knows nothing about movies, and nothing here is ever sent to a guest.
export class Access {
  invite = { token: secret(), expires: Date.now() + EVENING }
  pin = freshPin()
  locked = false
  approval = false
  // Wrong PINs since the PIN was made. A four-digit PIN must not survive endless guessing.
  private wrong = 0
  private pairings: Partial<Record<'pc' | 'phone', Pairing>> = {}
  private members = new Map<string, Member>()
  private throttle = new Throttle()

  get guarded() {
    return this.wrong >= 50
  }
  list = () => [...this.members.values()]
  bySession = (session: string | undefined) => (session ? this.members.get(session) : undefined)
  byId = (id: string) => this.list().find((m) => m.id === id)
  bySeat = (seat: Seat) => this.list().find((m) => m.seat === seat)

  renewInvite(now = Date.now()) {
    // Whoever gets the new link is welcome again.
    for (const m of this.list()) if (m.status === 'refused') this.forget(m)
    this.invite = { token: secret(), expires: now + EVENING }
    this.renewPin()
  }
  renewPin() {
    this.pin = freshPin()
    this.wrong = 0
    this.throttle.clear()
  }
  // A code for the host's own device. It works once, and a newer one replaces it.
  pair(seat: 'pc' | 'phone', remote = false, now = Date.now()) {
    const token = secret()
    this.pairings[seat] = { token, expires: now + PAIRING, remote }
    return token
  }
  pairing(seat: 'pc' | 'phone', now = Date.now()) {
    const p = this.pairings[seat]
    return p && p.expires > now ? p : null
  }
  usePairing(
    source: string,
    token: unknown,
    now = Date.now(),
  ): { member: Member } | { error: JoinProblem; wait?: number } {
    const wait = this.throttle.wait(source, now)
    if (wait) return { error: 'slow', wait: Math.ceil(wait / 1000) }
    for (const seat of ['pc', 'phone'] as const) {
      const p = this.pairing(seat, now)
      if (!p || !equal(p.token, token)) continue
      delete this.pairings[seat]
      return { member: this.enroll('', seat, 'waiting', p.remote, now) }
    }
    this.throttle.fail(source, now)
    return { error: 'link' }
  }
  // Everything a guest can get wrong, in an order that tells strangers nothing about the room.
  check(
    source: string,
    invite: unknown,
    pin: unknown,
    now = Date.now(),
  ): { error: JoinProblem; wait?: number } | null {
    const wait = this.throttle.wait(source, now)
    if (wait) return { error: 'slow', wait: Math.ceil(wait / 1000) }
    if (this.invite.expires <= now || !equal(this.invite.token, invite)) {
      this.throttle.fail(source, now)
      return { error: 'link' }
    }
    if (this.guarded) return { error: 'locked' }
    if (!equal(this.pin, pin)) {
      this.wrong++
      this.throttle.fail(source, now)
      return { error: 'pin' }
    }
    return this.locked ? { error: 'locked' } : null
  }
  enroll(name: string, seat: Seat, status: Member['status'], remote = false, now = Date.now()) {
    const member: Member = {
      id: randomUUID(),
      name,
      seat,
      remote,
      status,
      session: secret(),
      since: now,
    }
    this.members.set(member.session, member)
    return member
  }
  // The same name twice would make messages ambiguous.
  unique(name: string, taken: string[]) {
    const used = new Set(taken.map((n) => n.toLowerCase()))
    if (!used.has(name.toLowerCase())) return name
    for (let n = 2; ; n++) {
      const next =
        [...name]
          .slice(0, NAME_LIMIT - 3)
          .join('')
          .trim() +
        ' ' +
        n
      if (!used.has(next.toLowerCase())) return next
    }
  }
  // A removed browser keeps its cookie, so the same browser cannot simply come back.
  refuse(member: Member) {
    member.status = 'refused'
  }
  forget(member: Member) {
    this.members.delete(member.session)
  }
}

// Limits how often one address may ask for anything, so a broken or hostile page cannot use up the
// host's ngrok allowance. Everybody in one home shares an address, so this is generous.
export class Pace {
  private seen = new Map<string, { count: number; since: number }>()
  constructor(
    private limit = 300,
    private span = 60000,
  ) {}
  ok(from: string, now = Date.now()) {
    let mine = this.seen.get(from)
    if (!mine || now - mine.since >= this.span) {
      // Old addresses are dropped here, so the list never grows for long.
      if (this.seen.size >= 1000)
        for (const [who, s] of this.seen) if (now - s.since >= this.span) this.seen.delete(who)
      if (this.seen.size >= 5000 && !mine) return false
      this.seen.set(from, (mine = { count: 0, since: now }))
    }
    return ++mine.count <= this.limit
  }
}
// How many bytes one person may fetch. Without it, asking for the same photo again and again would
// cost the host the whole month.
export class Allowance {
  private used = 0
  private since = 0
  constructor(
    private limit = 100 * 1048576,
    private span = 600000,
  ) {}
  take(bytes: number, now = Date.now()) {
    if (now - this.since >= this.span) {
      this.used = 0
      this.since = now
    }
    if (this.used + bytes > this.limit) return false
    this.used += bytes
    return true
  }
}
