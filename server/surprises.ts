import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { attempt } from './history.ts'
import { giftLimits, kinds, type Gift, type Surprise } from '../shared/room.ts'

const MAX_ITEMS = 30,
  MAX_PHOTOS = 60
type Problem = 'invalid' | 'past' | 'range' | 'busy' | 'missing' | 'full' | 'nobody'
// One delivery to one person. Without a person it is for the only guest.
type Waiting = { id: string; batch: string; delivery: string; to?: string; needsReady: boolean }
type Address = { to: string[]; got: string[] }
export type Guest = { id: string; online: boolean; ready: boolean }

export function jpegSize(b: Buffer) {
  if (b.length < 20 || b.readUInt32BE(0) >>> 8 !== 0xffd8ff) return null
  let i = 2
  while (i + 9 < b.length && b[i] === 0xff) {
    const marker = b[i + 1]
    if (marker >= 0xc0 && marker <= 0xc2) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }
    i += 2 + b.readUInt16BE(i + 2)
  }
  return null
}
// Holds everything the guest must not know about. Never add any of this to State.
export class Surprises {
  private released: { gift: Gift; batch: string }[] = []
  private items = new Map<string, Surprise>()
  private queue: Waiting[] = []
  // What is on its way to each guest right now.
  private flights = new Map<string, Waiting>()
  // Which guests have received which photo.
  private opened = new Map<string, Set<string>>()
  // Kept apart from the database, because a guest's ID lasts only as long as the room.
  private addresses = new Map<string, Address>()
  private next = new Map<string, number>()
  constructor(
    private db: DatabaseSync,
    private folder = 'media/surprises',
    private changed: () => void = () => {},
    private gap = 6000,
  ) {
    db.exec(`CREATE TABLE IF NOT EXISTS surprises
      (id TEXT PRIMARY KEY, kind TEXT NOT NULL, text TEXT NOT NULL, photo TEXT, at REAL, status TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, created INTEGER NOT NULL)`)
    for (const row of db.prepare('SELECT * FROM surprises').all() as any[])
      this.items.set(row.id, { ...row, photo: row.photo ?? undefined })
    this.retire()
  }
  list(): Surprise[] {
    return [...this.items.values()].map((s) => ({ ...s, ...this.addresses.get(s.id) }))
  }
  // Every guest sees only what was meant for them.
  releasedTo(id: string) {
    return this.released.map((r) => r.gift).filter((g) => g.to.includes(id))
  }
  // The host sees one gift, with everybody who received it.
  delivered(): Gift[] {
    const all = new Map<string, Gift>()
    for (const { gift, batch } of this.released) {
      const known = all.get(batch)
      if (known) known.to.push(...gift.to)
      else all.set(batch, { ...gift, id: batch, to: [...gift.to] })
    }
    return [...all.values()]
  }
  private store(item: Surprise) {
    this.items.set(item.id, item)
    attempt(() =>
      this.db
        .prepare('INSERT OR REPLACE INTO surprises VALUES (?,?,?,?,?,?)')
        .run(item.id, item.kind, item.text, item.photo ?? null, item.at, item.status),
    )
  }
  private drop(id: string) {
    this.items.delete(id)
    this.addresses.delete(id)
    attempt(() => this.db.prepare('DELETE FROM surprises WHERE id = ?').run(id))
  }
  save(
    plan: any,
    movie: { started: boolean; position: number; duration: number },
    guests: string[] = [],
  ): Problem | null {
    if (!plan || typeof plan !== 'object') return 'invalid'
    const { id, kind, text, photo, at, mode, to } = plan
    if (
      typeof id !== 'string' ||
      !/^[\w-]{8,64}$/.test(id) ||
      !kinds.includes(kind) ||
      typeof text !== 'string' ||
      text.length > giftLimits[kind as Surprise['kind']] ||
      !['draft', 'schedule', 'now'].includes(mode) ||
      (at !== null && (!Number.isFinite(at) || at < 1 || at > 86400)) ||
      (to !== undefined &&
        (!Array.isArray(to) || !to.length || to.some((who) => !guests.includes(who)))) ||
      (photo !== undefined && (kind !== 'photo' || !this.owns(photo)))
    )
      return 'invalid'
    // Drafts may be unfinished. Anything that can reach the guest has to be complete.
    if (mode !== 'draft' && ((kind === 'letter' && !text.trim()) || (kind === 'photo' && !photo)))
      return 'invalid'
    if (this.items.get(id)?.status === 'waiting') return 'busy'
    if (!this.items.has(id) && this.items.size >= MAX_ITEMS) return 'full'
    if (mode === 'schedule') {
      if (at === null) return 'invalid'
      if (movie.started && at <= movie.position) return 'past'
      if (movie.duration && at > movie.duration) return 'range'
    }
    // Decided now and never widened, so nobody who joins later receives it by accident.
    const people: string[] = to
      ? [...new Set<string>(to)]
      : mode !== 'draft' && guests.length === 1
        ? guests
        : []
    if (mode !== 'draft' && !people.length && guests.length) return 'nobody'
    if (people.length) this.addresses.set(id, { to: [...people], got: [] })
    else this.addresses.delete(id)
    const status = mode === 'schedule' ? 'scheduled' : 'draft'
    this.store({
      id,
      kind,
      text: text.trim(),
      ...(photo ? { photo } : {}),
      at,
      status,
    })
    if (mode === 'now') this.enqueue(id, false)
    void this.sweep()
    this.changed()
    return null
  }
  private enqueue(id: string, needsReady: boolean) {
    this.store({ ...this.items.get(id)!, status: 'waiting' })
    const batch = randomUUID()
    for (const to of this.addresses.get(id)?.to ?? [undefined])
      this.queue.push({ id, batch, delivery: randomUUID(), to, needsReady })
  }
  private flying(id: string) {
    return [...this.flights.values()].some((f) => f.id === id)
  }
  private unqueue(id: string) {
    this.queue = this.queue.filter((q) => q.id !== id)
  }
  // Takes back what has not arrived yet. If somebody already has it, only the others are left out.
  cancel(id: string): Problem | null {
    const item = this.items.get(id)
    if (!item) return 'missing'
    if (item.status === 'received' || this.flying(id)) return 'busy'
    this.unqueue(id)
    const address = this.addresses.get(id)
    for (const who of address?.to ?? [])
      if (item.photo && !this.releasedTo(who).some((g) => g.photo === item.photo))
        this.opened.get(item.photo)?.delete(who)
    if (address?.got.length) {
      address.to = address.got
      this.store({ ...item, status: 'received' })
    } else this.store({ ...item, status: 'draft' })
    this.changed()
    return null
  }
  remove(id: string): Problem | null {
    if (!this.items.has(id)) return 'missing'
    if (this.flying(id)) return 'busy'
    this.unqueue(id)
    this.drop(id)
    void this.sweep()
    this.changed()
    return null
  }
  // Follows the shared movie position, never the wall clock.
  advance(position: number) {
    const due = [...this.items.values()]
      .filter((s) => s.status === 'scheduled' && s.at! <= position)
      .sort((a, b) => a.at! - b.at!)
    for (const s of due) this.enqueue(s.id, true)
    if (due.length) this.changed()
  }
  // A forward seek passes over surprises instead of releasing a burst of them.
  jump(target: number) {
    const passed = [...this.items.values()].filter((s) => s.status === 'scheduled' && s.at! < target)
    for (const s of passed) this.store({ ...s, status: 'skipped' })
    if (passed.length) this.changed()
  }
  // One at a time for each person, spaced out. Only a confirmed receipt counts as delivered, and
  // somebody who is away does not hold up the others.
  pump(guests: Guest[], deliver: (gift: Gift, done: (ok: boolean) => void) => void, now = Date.now()) {
    for (const { id: to, online, ready } of guests) {
      if (!online || this.flights.has(to) || now < (this.next.get(to) ?? 0)) continue
      const entry = this.queue.find(
        (q) => (q.to ? q.to === to : guests.length === 1) && (ready || !q.needsReady),
      )
      if (!entry) continue
      // From the first attempt on it belongs to this person.
      if (!entry.to) {
        entry.to = to
        this.addresses.set(entry.id, { to: [to], got: [] })
      }
      const { kind, text, photo } = this.items.get(entry.id)!
      const gift: Gift = {
        id: entry.delivery,
        kind,
        text,
        time: now,
        to: [to],
        ...(photo ? { photo } : {}),
      }
      this.flights.set(to, entry)
      if (photo) this.opened.set(photo, (this.opened.get(photo) ?? new Set()).add(to))
      deliver(gift, (ok) => {
        if (this.flights.get(to) !== entry) return
        this.flights.delete(to)
        this.next.set(to, now + (ok ? this.gap : 1000))
        if (!ok) return
        this.queue = this.queue.filter((q) => q !== entry)
        this.addresses.get(entry.id)?.got.push(to)
        this.released.push({ gift, batch: entry.batch })
        this.settle(entry.id)
        this.changed()
      })
    }
  }
  private settle(id: string) {
    if (!this.queue.some((q) => q.id === id)) this.store({ ...this.items.get(id)!, status: 'received' })
  }
  private forget() {
    this.released = []
    this.opened.clear()
    this.flights.clear()
    this.next.clear()
  }
  // What was only for somebody who left goes back to the host. It never reaches anybody else.
  guestLeft(id: string) {
    this.released = this.released.filter((r) => !r.gift.to.includes(id))
    for (const who of this.opened.values()) who.delete(id)
    this.flights.delete(id)
    this.next.delete(id)
    this.queue = this.queue.filter((q) => q.to !== id)
    for (const item of [...this.items.values()]) {
      const address = this.addresses.get(item.id),
        open = item.status === 'scheduled' || item.status === 'waiting'
      if (address && !address.to.includes(id)) continue
      if (address) {
        address.to = address.to.filter((who) => who !== id)
        address.got = address.got.filter((who) => who !== id)
      }
      if (address?.to.length) {
        if (item.status === 'waiting') this.settle(item.id)
        continue
      }
      // Without a name it was for the only guest, and that may have been this one.
      this.addresses.delete(item.id)
      if (!open) continue
      this.unqueue(item.id)
      this.store({ ...item, status: 'draft' })
    }
    this.changed()
  }
  // Plans from an older UsFlix, as drafts. They count only after done(), once everything is written.
  adopt(rows: any[], photo: (id: unknown) => string | null) {
    const fresh: Surprise[] = []
    for (const row of rows) {
      if (this.items.size + fresh.length >= MAX_ITEMS) break
      if (this.items.has(row.id) || row.status === 'received' || !kinds.includes(row.kind)) continue
      const kept = row.photo ? photo(row.photo) : null
      if (row.kind === 'photo' && !kept) continue
      fresh.push({
        ...{ id: String(row.id), kind: row.kind, text: String(row.text), status: 'draft' },
        ...(kept ? { photo: kept } : {}),
        at: typeof row.at === 'number' ? row.at : null,
      })
    }
    for (const s of fresh) {
      this.db
        .prepare('INSERT INTO surprises VALUES (?,?,?,?,?,?)')
        .run(s.id, s.kind, s.text, s.photo ?? null, s.at, s.status)
      if (s.photo) this.db.prepare('INSERT OR IGNORE INTO photos VALUES (?,?)').run(s.photo, Date.now())
    }
    return {
      count: fresh.length,
      done: () => {
        for (const s of fresh) this.items.set(s.id, s)
        if (fresh.length) this.changed()
      },
    }
  }
  expire() {
    this.retire()
    this.changed()
  }
  // Room end or restart. Plans go back to drafts and delivered gifts are erased.
  private retire() {
    this.forget()
    this.addresses.clear()
    this.queue = []
    for (const s of [...this.items.values()]) {
      if (s.status === 'received') this.drop(s.id)
      else if (s.status !== 'draft') this.store({ ...s, status: 'draft' })
    }
    void this.sweep(true)
  }
  private owns(id: unknown) {
    return typeof id === 'string' && !!this.db.prepare('SELECT id FROM photos WHERE id = ?').get(id)
  }
  private path(id: string) {
    return join(this.folder, id + '.jpg')
  }
  async addPhoto(bytes: Buffer) {
    const size = jpegSize(bytes)
    if (!size || !size.w || !size.h || Math.max(size.w, size.h) > 2000) return null
    const { total } = this.db.prepare('SELECT count(*) AS total FROM photos').get() as { total: number }
    if (total >= MAX_PHOTOS) return null
    const id = randomBytes(32).toString('hex')
    this.db.prepare('INSERT INTO photos VALUES (?,?)').run(id, Date.now())
    mkdirSync(this.folder, { recursive: true })
    await writeFile(this.path(id), bytes, { flag: 'wx' })
    return id
  }
  async photo(id: string, guest?: string) {
    if (!this.owns(id) || (guest !== undefined && !this.opened.get(id)?.has(guest))) return null
    return await readFile(this.path(id)).catch(() => null)
  }
  // Removes only copies this app made and recorded, never other files in the folder.
  private async sweep(all = false) {
    const used = new Set(
      [...this.items.values(), ...this.released.map((r) => r.gift)].map((s) => s.photo),
    )
    const rows = this.db.prepare('SELECT id, created FROM photos').all() as {
      id: string
      created: number
    }[]
    for (const { id, created } of rows) {
      // A recent upload may belong to an editor that is still open.
      if (used.has(id) || (!all && Date.now() - created < 3600000)) continue
      if (!attempt(() => this.db.prepare('DELETE FROM photos WHERE id = ?').run(id))) return
      await unlink(this.path(id)).catch(() => {})
    }
  }
}
