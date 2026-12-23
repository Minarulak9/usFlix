export const roles = ['host', 'guest'] as const
export type Role = (typeof roles)[number]
export type Movie = { bytes: number; duration: number; sample: string }
export type Seat = {
  online: boolean
  file: Movie | null
  ready: boolean
  checking?: boolean
  reselect?: boolean
}
export type Details = { title: string; download: string }
export type Timeline = { rev: number; playing: boolean; at: number; pos: number; started: boolean }
export type State = {
  seats: Record<Role, Seat>
  clock: Timeline
  reason: string
  resume: number
  details: Details
}
export type Command = {
  rev: number
  action: 'play' | 'pause' | 'seek' | 'resume' | 'break' | 'listen'
  pos?: number
}
// The wave holds loudness from 0 to 9, for drawing the message before it is downloaded.
export type Note = { id: string; role: Role; time: number; seconds: number; wave: number[] }
export const other = (role: Role): Role => (role === 'host' ? 'guest' : 'host')
export const position = (c: Timeline, now: number) =>
  c.pos + (c.playing ? Math.max(0, now - c.at) / 1000 : 0)
export function matches(s: State) {
  const a = s.seats.host.file,
    b = s.seats.guest.file
  return (
    !!a && !!b && a.bytes === b.bytes && a.sample === b.sample && Math.abs(a.duration - b.duration) < 0.5
  )
}
export const ready = (s: State) =>
  matches(s) && roles.every((r) => s.seats[r].online && s.seats[r].ready)
export function rateFor(drift: number) {
  return Math.abs(drift) < 0.1 ? 1 : drift > 0 ? 1.03 : 0.97
}
export const TEXT_LIMIT = 500
// Generous enough for a whole evening. Everything is cleared when movie night ends.
export const HISTORY_LIMIT = 500
export const PHOTO_LIMIT = 100
export const NOTE_LIMIT = 100
export type Picture = { id: string; w: number; h: number }
export const emojis = ['❤️', '😂', '😮', '🥰', '😘', '👏'] as const
export type Emoji = (typeof emojis)[number]
// The ID is the sender's role plus an ID made on their phone, so a retry is recognizable.
export type Message = {
  id: string
  role: Role
  time: number
  text: string
  gif?: string
  photo?: Picture
}
export type Draft = { id: string; text?: string; gif?: string; photo?: string }
export type Log = { epoch: string; items: Message[] }
export type Receipt = { message: Message } | { error: 'invalid' | 'busy' }
export type Reaction = { role: Role; emoji: Emoji }
export const kinds = ['hearts', 'letter', 'photo'] as const
export type Kind = (typeof kinds)[number]
export const giftLimits: Record<Kind, number> = { hearts: 80, letter: 1500, photo: 160 }
// Only the host's phone ever receives this type.
export type Surprise = {
  id: string
  kind: Kind
  text: string
  photo?: string
  at: number | null
  status: 'draft' | 'scheduled' | 'skipped' | 'waiting' | 'received'
}
export type Plan = Pick<Surprise, 'id' | 'kind' | 'text' | 'photo' | 'at'> & {
  mode: 'draft' | 'schedule' | 'now'
}
// What the guest receives at the reveal. Every send has its own ID, so "send again" works.
export type Gift = { id: string; kind: Kind; text: string; photo?: string; time: number }
// Why a phone lost its seat. Moved means the room was reopened at a public address.
export type Closing = 'ended' | 'replaced' | 'moved'
