import { randomUUID } from 'node:crypto'
import { TEXT_LIMIT, HISTORY_LIMIT, type Log, type Message, type Role } from '../shared/room.js'

// Lives in memory only. Kept apart from Room so messages never touch the movie clock.
export class Chat {
  log: Log = { epoch: randomUUID(), items: [] }
  // Outlives the visible history so a very late retry is not posted twice.
  private seen = new Map<string, Message>()
  constructor(private hasGif: (id: string) => boolean = () => false) {}
  add(role: Role, draft: unknown, now = Date.now()): { message: Message; fresh: boolean } | null {
    if (!draft || typeof draft !== 'object') return null
    const { id, text = '', gif } = draft as Record<string, unknown>
    if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id)) return null
    const key = role + '-' + id
    const known = this.seen.get(key)
    if (known) return { message: known, fresh: false }
    if (typeof text !== 'string' || text.length > TEXT_LIMIT) return null
    if (gif !== undefined && (typeof gif !== 'string' || !this.hasGif(gif))) return null
    const clean = text.trim()
    if (!clean && !gif) return null
    const message: Message = { id: key, role, time: now, text: clean, ...(gif ? { gif } : {}) }
    this.seen.set(key, message)
    while (this.seen.size > HISTORY_LIMIT * 10) this.seen.delete(this.seen.keys().next().value!)
    this.log.items = [...this.log.items, message].slice(-HISTORY_LIMIT)
    return { message, fresh: true }
  }
  clear() {
    this.log = { epoch: randomUUID(), items: [] }
    this.seen.clear()
  }
}
export function bucket(limit: number, span = 5000) {
  let left = limit,
    since = 0
  return (now = Date.now()) => {
    if (now - since > span) {
      left = limit
      since = now
    }
    return --left >= 0
  }
}
