import { randomUUID } from 'node:crypto'
import {
  TEXT_LIMIT,
  HISTORY_LIMIT,
  PHOTO_LIMIT,
  type Log,
  type Message,
  type Picture,
  type Author,
} from '../shared/room.js'
import { jpegSize } from './surprises.js'

// Lives in memory only. Kept apart from Room so messages never touch the movie clock.
export class Chat {
  log: Log = { epoch: randomUUID(), items: [] }
  // Outlives the visible history so a very late retry is not posted twice.
  private seen = new Map<string, Message>()
  // Shared photos live here, in memory. Secret ones are kept elsewhere, by Surprises.
  private photos = new Map<string, { picture: Picture; bytes: Buffer }>()
  constructor(private hasGif: (id: string) => boolean = () => false) {}
  addPhoto(bytes: Buffer) {
    const size = jpegSize(bytes)
    if (!size || !size.w || !size.h || Math.max(size.w, size.h) > 2000) return null
    if (this.photos.size >= PHOTO_LIMIT) return null
    const picture = { id: randomUUID(), ...size }
    this.photos.set(picture.id, { picture, bytes })
    return picture
  }
  photo(id: string) {
    return this.photos.get(id)?.bytes
  }
  add(by: Author, draft: unknown, now = Date.now()): { message: Message; fresh: boolean } | null {
    if (!draft || typeof draft !== 'object') return null
    const { id, text = '', gif, photo } = draft as Record<string, unknown>
    if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id)) return null
    const key = by.id + '-' + id
    const known = this.seen.get(key)
    if (known) return { message: known, fresh: false }
    if (typeof text !== 'string' || text.length > TEXT_LIMIT) return null
    if (gif !== undefined && (typeof gif !== 'string' || !this.hasGif(gif))) return null
    const shared = typeof photo === 'string' ? this.photos.get(photo) : undefined
    if (photo !== undefined && !shared) return null
    const clean = text.trim()
    if (!clean && !gif && !shared) return null
    const message: Message = {
      id: key,
      by,
      time: now,
      text: clean,
      ...(gif ? { gif } : {}),
      ...(shared ? { photo: shared.picture } : {}),
    }
    this.seen.set(key, message)
    while (this.seen.size > HISTORY_LIMIT * 10) this.seen.delete(this.seen.keys().next().value!)
    this.log.items = [...this.log.items, message].slice(-HISTORY_LIMIT)
    return { message, fresh: true }
  }
  clear() {
    this.log = { epoch: randomUUID(), items: [] }
    this.seen.clear()
    this.photos.clear()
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
