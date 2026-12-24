import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { giftLimits, kinds, type Gift, type Surprise } from '../shared/room.js'

const MAX_ITEMS = 30,
  MAX_PHOTOS = 60
type Problem = 'invalid' | 'past' | 'range' | 'busy' | 'missing' | 'full'
type Waiting = { id: string; delivery: string; needsReady: boolean }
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
  released: Gift[] = []
  private items = new Map<string, Surprise>()
  private queue: Waiting[] = []
  private flight?: Waiting
  // Which guests have received which photo.
  private opened = new Map<string, Set<string>>()
  // Kept apart from the database, because a guest's ID lasts only as long as the room.
  private recipients = new Map<string, string>()
  private next = 0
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
    return [...this.items.values()].map((s) => {
      const to = this.recipients.get(s.id)
      return to ? { ...s, to } : s
    })
  }
  // Every guest sees only what was meant for them.
  releasedTo(id: string) {
    return this.released.filter((g) => g.to === id)
  }
  private store(item: Surprise) {
    this.items.set(item.id, item)
    this.db
      .prepare('INSERT OR REPLACE INTO surprises VALUES (?,?,?,?,?,?)')
      .run(item.id, item.kind, item.text, item.photo ?? null, item.at, item.status)
  }
  private drop(id: string) {
    this.items.delete(id)
    this.recipients.delete(id)
    this.db.prepare('DELETE FROM surprises WHERE id = ?').run(id)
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
      (to !== undefined && !guests.includes(to)) ||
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
    if (to) this.recipients.set(id, to)
    else this.recipients.delete(id)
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
    this.queue.push({ id, delivery: randomUUID(), needsReady })
  }
  // Takes back anything the guest has not received yet, and keeps it as a draft.
  cancel(id: string): Problem | null {
    const item = this.items.get(id)
    if (!item) return 'missing'
    if (item.status === 'received' || this.flight?.id === id) return 'busy'
    this.queue = this.queue.filter((q) => q.id !== id)
    this.store({ ...item, status: 'draft' })
    this.changed()
    return null
  }
  remove(id: string): Problem | null {
    if (!this.items.has(id)) return 'missing'
    if (this.flight?.id === id) return 'busy'
    this.queue = this.queue.filter((q) => q.id !== id)
    this.drop(id)
    void this.sweep()
    this.changed()
    return null
  }
  // Follows the shared movie position, never the wall clock.
  advance(position: number) {
    const due = this.list()
      .filter((s) => s.status === 'scheduled' && s.at! <= position)
      .sort((a, b) => a.at! - b.at!)
    for (const s of due) this.enqueue(s.id, true)
    if (due.length) this.changed()
  }
  // A forward seek passes over surprises instead of releasing a burst of them.
  jump(target: number) {
    const passed = this.list().filter((s) => s.status === 'scheduled' && s.at! < target)
    for (const s of passed) this.store({ ...s, status: 'skipped' })
    if (passed.length) this.changed()
  }
  // One at a time, spaced out. Only a confirmed receipt counts as delivered.
  pump(guests: Guest[], deliver: (gift: Gift, done: (ok: boolean) => void) => void, now = Date.now()) {
    if (this.flight || now < this.next) return
    // Somebody who is away does not hold up what is waiting for others.
    let guest: Guest | undefined
    const entry = this.queue.find((q) => {
      const to = this.recipients.get(q.id)
      guest = to ? guests.find((g) => g.id === to) : guests.length === 1 ? guests[0] : undefined
      return !!guest?.online && (guest.ready || !q.needsReady)
    })
    if (!entry || !guest) return
    const to = guest.id
    const { kind, text, photo } = this.items.get(entry.id)!
    const gift: Gift = {
      id: entry.delivery,
      kind,
      text,
      time: now,
      to,
      ...(photo ? { photo } : {}),
    }
    this.flight = entry
    if (photo) this.opened.set(photo, (this.opened.get(photo) ?? new Set()).add(to))
    deliver(gift, (ok) => {
      if (this.flight !== entry) return
      this.flight = undefined
      this.next = now + (ok ? this.gap : 1000)
      if (!ok) return
      this.queue = this.queue.filter((q) => q !== entry)
      this.store({ ...this.items.get(entry.id)!, status: 'received' })
      this.released.push(gift)
      this.changed()
    })
  }
  private forget() {
    this.released = []
    this.opened.clear()
    this.flight = undefined
    this.next = 0
  }
  // Plans for somebody who left stay with the host, who can choose another person.
  guestLeft(id: string) {
    this.released = this.released.filter((g) => g.to !== id)
    for (const who of this.opened.values()) who.delete(id)
    for (const [plan, to] of this.recipients) {
      if (to !== id) continue
      // Back to a draft, or it would reach whoever happens to be here next.
      const item = this.items.get(plan)
      this.queue = this.queue.filter((q) => q.id !== plan)
      if (item && item.status !== 'received') this.store({ ...item, status: 'draft' })
      this.recipients.delete(plan)
    }
    this.changed()
  }
  expire() {
    this.retire()
    this.changed()
  }
  // Room end or restart. Plans go back to drafts and delivered gifts are erased.
  private retire() {
    this.forget()
    this.recipients.clear()
    this.queue = []
    for (const s of this.list()) {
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
    const used = new Set([...this.items.values(), ...this.released].map((s) => s.photo))
    const rows = this.db.prepare('SELECT id, created FROM photos').all() as {
      id: string
      created: number
    }[]
    for (const { id, created } of rows) {
      // A recent upload may belong to an editor that is still open.
      if (used.has(id) || (!all && Date.now() - created < 3600000)) continue
      this.db.prepare('DELETE FROM photos WHERE id = ?').run(id)
      await unlink(this.path(id)).catch(() => {})
    }
  }
}
