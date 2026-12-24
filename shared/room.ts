// Raised whenever a page and a server of different versions could misunderstand each other.
export const PROTOCOL = 3
// Watching devices, including the host's own. A remote control does not take a place.
export const CAPACITY = 8
export const NAME_LIMIT = 24
export const speeds = [0.75, 1, 1.25, 1.5, 2] as const

export type Movie = { bytes: number; duration: number; sample: string }
// The movie belongs to the room. The host picks it on the PC, or else on their own device.
export type Film = Movie & {
  version: string
  title: string
  source: 'pc' | 'device'
}
// The host can have two devices at once, for example a PC on the TV and a phone in hand.
export const seats = ['pc', 'phone', 'guest'] as const
export type Seat = (typeof seats)[number]
export type Person = {
  id: string
  name: string
  seat: Seat
  // Controls the room without playing the movie.
  remote: boolean
  online: boolean
  // The page is in the background, or this device paused by itself.
  away: boolean
  file: Movie | null
  ready: boolean
  checking: boolean
  // Receives the movie from the PC and cannot play it yet.
  fetching: boolean
  reselect: boolean
}
export type Timeline = {
  rev: number
  playing: boolean
  at: number
  pos: number
  started: boolean
  speed: number
}
export type Settings = {
  control: 'everyone' | 'host'
  // The host sends the movie to whoever asks for it.
  share: boolean
  // People may talk to each other. Nobody is ever connected without joining.
  call: boolean
  // Photos, GIFs and voice messages. They use the host's ngrok data.
  extras: boolean
}
// Somebody who joined the call, with what they turned on.
export type Caller = { id: string; mic: boolean; camera: boolean }
// More cameras than this would need more upload than most homes have.
export const CAMERAS = 4
export type State = {
  call: Caller[]
  film: Film | null
  people: Person[]
  clock: Timeline
  reason: string
  resume: number
  settings: Settings
}
export type Command = {
  rev: number
  film: string
  action: 'play' | 'pause' | 'seek' | 'resume' | 'break' | 'listen' | 'speed'
  pos?: number
  speed?: number
  // The host chose to start although somebody is still getting ready.
  partial?: boolean
}
export type Outcome = { ok: true } | { error: 'stale' | 'denied' | 'unready' | 'waiting' | 'invalid' }

export const isHost = (p: { seat: Seat }) => p.seat !== 'guest'
export const position = (c: Timeline, now: number) =>
  c.pos + (c.playing ? (Math.max(0, now - c.at) / 1000) * c.speed : 0)
// A quick check for the same copy, not proof that every byte is equal.
export const fits = (film: Movie | null, file: Movie | null) =>
  !!film &&
  !!file &&
  film.bytes === file.bytes &&
  film.sample === file.sample &&
  Math.abs(film.duration - file.duration) < 0.5
// Can show the movie right now.
export const active = (s: State, p: Person) =>
  !p.remote && p.online && !p.away && p.ready && fits(s.film, p.file)
export const viewers = (s: State) => s.people.filter((p) => !p.remote)
export const watching = (s: State) => s.people.filter((p) => active(s, p))
// Everybody who is here and wants to watch, but cannot yet.
export const unready = (s: State) => viewers(s).filter((p) => p.online && !active(s, p))
export const mayControl = (s: State, p: Person) =>
  isHost(p) || (s.settings.control === 'everyone' && active(s, p))

// How fast to play so that a small gap closes without a visible jump.
export function rateFor(drift: number, speed = 1) {
  return Math.abs(drift) < 0.1 ? speed : speed * (drift > 0 ? 1.03 : 0.97)
}

// Who wrote something. It keeps its name after that person has left.
export type Author = { id: string; name: string; host: boolean }
// Both devices of the host speak as one person.
export const same = (a: Author, b: Author) => a.id === b.id || (a.host && b.host)
// The wave holds loudness from 0 to 9, for drawing the message before it is downloaded.
export type Note = {
  id: string
  by: Author
  time: number
  seconds: number
  wave: number[]
}
export const TEXT_LIMIT = 500
// Generous enough for a whole evening. Everything is cleared when movie night ends.
export const HISTORY_LIMIT = 500
export const PHOTO_LIMIT = 100
export const NOTE_LIMIT = 100
export type Picture = { id: string; w: number; h: number }
export const emojis = [
  ...(['❤️', '😂', '😮', '🥰', '😘', '👏'] as const),
  ...(['😍', '😭', '🔥', '🎉', '👍', '🍿'] as const),
] as const
export type Emoji = (typeof emojis)[number]
// The ID is the sender's ID plus an ID made on their device, so a retry is recognizable.
export type Message = {
  id: string
  by: Author
  time: number
  text: string
  gif?: string
  photo?: Picture
}
export type Draft = { id: string; text?: string; gif?: string; photo?: string }
export type Log = { epoch: string; items: Message[] }
export type Receipt = { message: Message } | { error: 'invalid' | 'busy' }
export type Reaction = { by: Author; emoji: Emoji }
export const kinds = ['hearts', 'letter', 'photo'] as const
export type Kind = (typeof kinds)[number]
export const giftLimits: Record<Kind, number> = {
  hearts: 80,
  letter: 1500,
  photo: 160,
}
// Only the host's devices ever receive this type.
export type Surprise = {
  id: string
  kind: Kind
  text: string
  photo?: string
  at: number | null
  // The guests it is for, chosen by the host. Empty means the only guest.
  to?: string[]
  // Who has it already.
  got?: string[]
  status: 'draft' | 'scheduled' | 'skipped' | 'waiting' | 'received'
}
export type Plan = Pick<Surprise, 'id' | 'kind' | 'text' | 'photo' | 'at' | 'to'> & {
  mode: 'draft' | 'schedule' | 'now'
}
// What the guest receives at the reveal. Every send has its own ID, so "send again" works.
export type Gift = {
  id: string
  kind: Kind
  text: string
  photo?: string
  time: number
  // Guests find only themselves here. The host sees everybody who received it.
  to: string[]
}

// The largest description of a connection that a browser may send.
export const OFFER_LIMIT = 65536
export type Turn = { place: number } | { error: 'off' }

// Why a device lost its place.
export type Closing = 'ended' | 'removed' | 'replaced'
export type JoinProblem = 'link' | 'pin' | 'slow' | 'locked' | 'full' | 'name' | 'removed' | 'update'
export type JoinReply =
  { status: 'in' | 'waiting'; id: string; seat: Seat } | { error: JoinProblem; wait?: number }
export type Me = {
  protocol: number
  status: 'in' | 'waiting' | 'refused' | 'none'
  id: string
  seat: Seat | null
}
// Marks the part after # of a link that connects the host's own device.
export const HOST_LINK = 'host-'
// What a person is doing, in the words that everybody sees.
export function standing(state: State, p: Person) {
  if (!p.online) return 'Reconnecting'
  if (p.remote) return 'Remote control'
  if (p.fetching && !p.file) return 'Getting the movie'
  if (p.checking) return 'Checking the file'
  if (p.reselect) return 'Choosing the file again'
  if (!p.file) return 'Choosing a file'
  if (state.film && !fits(state.film, p.file)) return 'Different file'
  if (p.away) return 'Away'
  if (!p.ready) return 'Checking the sound'
  return state.clock.playing ? 'Watching' : 'Ready'
}
