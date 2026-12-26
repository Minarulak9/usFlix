// Owns the movie file in the browser's private storage. Everything heavy happens here: checking,
// writing, reading and building segments. The page itself only passes messages.
import { locate, MovieError, parse, type Index, type Track } from '../../shared/media'
import { tracksOf } from './container'
import { initialization, mime, piece, ranges, segment, startAt } from './fragment'
import { hex, read } from '../../shared/wire'
import { CHUNK, erase, HEAD, headOf, MAP_NAME, MOVIE_NAME, ROW, same, type Wanted } from './saved'

type Need = { need: number[] }
type Facts = {
  duration: number
  tracks: { kind: 'video' | 'audio'; mime: string }[]
  // It can only be played once all of it is here.
  whole?: boolean
}
const post = (message: unknown, transfer: Transferable[] = []) =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(message, transfer)

let handle: FileSystemSyncAccessHandle | undefined,
  // Remembers which chunks are stored and where, so a reloaded page can go on.
  map: FileSystemSyncAccessHandle | undefined,
  unsaved: number[] = [],
  size = 0,
  chunk = CHUNK,
  sums: (Uint8Array | undefined)[] = [],
  // Where each chunk is in storage. Chunks are kept in the order they arrive: writing far into an
  // empty file makes Windows fill everything before it first, which can take half a minute.
  slots = new Int32Array(0),
  used = 0,
  index: Index | undefined,
  sequence = 0

// The movie reaches the disk before the map says so. After a crash the map may know too little,
// but never too much.
function remember() {
  if (!unsaved.length) return
  handle!.flush()
  for (const i of unsaved) {
    const row = new Uint8Array(ROW)
    new DataView(row.buffer).setUint32(0, i)
    row.set(sums[i]!, 4)
    map!.write(row, { at: HEAD + slots[i] * ROW })
  }
  map!.flush()
  unsaved = []
}
function shut() {
  if (handle && map) remember()
  handle?.close()
  map?.close()
  handle = map = undefined
  unsaved = []
}
function write(bytes: Uint8Array, at: number) {
  for (let done = 0; done < bytes.length;) {
    const n = handle!.write(bytes.subarray(done) as Uint8Array<ArrayBuffer>, { at: at + done })
    // Some browsers report a full disk as a short write.
    if (!n) throw new DOMException('Storage is full', 'QuotaExceededError')
    done += n
  }
}
function fetchBytes(at: number, length: number) {
  const out = new Uint8Array(length)
  for (let done = 0; done < length;) {
    const from = at + done,
      inside = from % chunk,
      part = out.subarray(done, done + Math.min(chunk - inside, length - done)),
      n = handle!.read(part, { at: slots[(from - inside) / chunk] * chunk + inside })
    if (!n) throw new MovieError('damaged', 'the stored file is shorter than expected')
    done += n
  }
  return out
}
function missing(at: number, length: number, into = new Set<number>()) {
  if (at < 0 || at + length > size) throw new MovieError('damaged', 'a sample is outside the file')
  for (let i = Math.floor(at / chunk); i * chunk < at + length; i++) if (!sums[i]) into.add(i)
  return into
}

// The data channel keeps order, so only one chunk is ever incomplete.
let part: Uint8Array | undefined,
  current = -1,
  filled = 0
async function receive(message: ArrayBuffer) {
  const p = read(message)
  if (!p || !handle) return
  if (p.kind === 'data') {
    // Offset zero also restarts after a seek abandoned the previous chunk halfway.
    if (p.offset === 0) {
      current = p.index
      filled = 0
    }
    part ??= new Uint8Array(chunk)
    if (p.index !== current || p.offset !== filled || filled + p.bytes.length > chunk) return
    part.set(p.bytes, filled)
    filled += p.bytes.length
    return
  }
  const good = p.index === current && p.length === filled && p.index < sums.length
  current = -1
  const bytes = part!.subarray(0, filled) as Uint8Array<ArrayBuffer>
  const sum = good ? new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)) : null
  if (!sum || hex(sum) !== hex(p.sum) || filled !== Math.min(chunk, size - p.index * chunk))
    return post({ event: 'bad', index: p.index })
  if (!sums[p.index]) {
    // A chunk that turned out damaged goes back to its own place.
    if (slots[p.index] < 0) slots[p.index] = used++
    write(bytes, slots[p.index] * chunk)
    sums[p.index] = sum
    if (unsaved.push(p.index) >= 8) remember()
  }
  post({ event: 'stored', index: p.index })
}

const track = (kind: string) => {
  const t = index?.tracks.find((x) => x.kind === kind)
  if (!t) throw Error('No ' + kind)
  return t
}
const needs = (t: Track, from: number, seconds: number, into: Set<number>) => {
  const end = t.times[from] + seconds * t.timescale
  for (let i = from; i < t.count && t.times[i] < end;) {
    const span = piece(t, i)
    for (const r of ranges(t, span)) missing(r.at, r.length, into)
    i = span.to
  }
}

const commands = {
  // Goes on with what an earlier page stored, if it is the same movie.
  async open(movie: Wanted) {
    shut()
    const folder = await navigator.storage.getDirectory(),
      file = async (name: string) =>
        (await folder.getFileHandle(name, { create: true })).createSyncAccessHandle()
    map = await file(MAP_NAME)
    handle = await file(MOVIE_NAME)
    size = movie.bytes
    const count = Math.ceil(size / chunk),
      head = new Uint8Array(HEAD)
    sums = Array(count)
    slots = new Int32Array(count).fill(-1)
    used = 0
    index = undefined
    current = -1
    part = undefined
    map.read(head, { at: 0 })
    const known = same(head, movie)
    if (known) {
      const rows = new Uint8Array(Math.max(0, Math.min(map.getSize() - HEAD, count * ROW)))
      map.read(rows, { at: HEAD })
      const v = new DataView(rows.buffer)
      for (; (used + 1) * ROW <= rows.length; used++) {
        const i = v.getUint32(used * ROW)
        if (i >= count || slots[i] >= 0) break
        slots[i] = used
        sums[i] = rows.slice(used * ROW + 4, (used + 1) * ROW)
      }
    } else {
      map.truncate(0)
      handle.truncate(0)
      const { quota = 0, usage = 0 } = await navigator.storage.estimate()
      if (quota && quota - usage < size * 1.05)
        throw new DOMException('Not enough space', 'QuotaExceededError')
      map.write(headOf(movie), { at: 0 })
    }
    // Claims the whole size now. Private windows can promise space they do not have, and that
    // should fail here instead of halfway through the movie.
    handle.truncate(count * chunk)
    map.flush()
    return {
      have: Uint8Array.from(slots, (slot) => (slot < 0 ? 0 : 1)),
      verified: known && !!head[HEAD - 1],
    }
  },
  // Finds and reads the movie's index, or says which chunks it needs for that.
  index(): Need | Facts {
    if (!index) {
      let wanted = new Set<number>()
      try {
        const place = locate({
          size,
          read: (at, length) => ((wanted = missing(at, length)).size ? null : fetchBytes(at, length)),
        })
        if ('at' in place) wanted = missing(place.at, place.length)
        if (wanted.size) return { need: [...wanted] }
        if ('need' in place) return { need: [] }
        index = parse(fetchBytes(place.at, place.length))
      } catch (err) {
        if (!(err instanceof MovieError)) throw err
        // Not an ordinary MP4, for example an MKV. The PC's own player opened it, so a browser may
        // do the same with the complete file.
        const length = Math.min(chunk, size)
        if ((wanted = missing(0, length)).size) return { need: [...wanted] }
        return { duration: 0, tracks: tracksOf(fetchBytes(0, length)), whole: true }
      }
    }
    return {
      duration: index.duration,
      tracks: index.tracks.map((t) => ({ kind: t.kind, mime: mime(t) })),
    }
  },
  start(kind: string) {
    const t = track(kind)
    return { bytes: initialization(index!, t), shift: t.shift }
  },
  place: (at: { kind: string; seconds: number }) => startAt(track(at.kind), at.seconds),
  next(at: { kind: string; from: number }): Need | { done: true } | { bytes: Uint8Array; to: number } {
    const t = track(at.kind)
    if (at.from >= t.count) return { done: true }
    const span = piece(t, at.from),
      parts = ranges(t, span),
      wanted = new Set<number>()
    for (const r of parts) missing(r.at, r.length, wanted)
    if (wanted.size) return { need: [...wanted] }
    const bytes = new Uint8Array(parts.reduce((sum, r) => sum + r.length, 0))
    let filled = 0
    for (const r of parts) {
      bytes.set(fetchBytes(r.at, r.length), filled)
      filled += r.length
    }
    return { bytes: segment(t, span, ++sequence, bytes), to: span.to }
  },
  // What must arrive first to play from here, soonest first.
  ahead(at: { from: Record<string, number>; seconds: number }) {
    const wanted = new Set<number>()
    for (let s = 0; s < at.seconds; s += 5)
      for (const [kind, from] of Object.entries(at.from)) {
        const t = track(kind)
        if (from >= t.count) continue
        const begin = t.times[from] + s * t.timescale
        let i = from
        while (i < t.count && t.times[i] < begin) i++
        needs(t, i, 5, wanted)
      }
    return [...wanted]
  },
  // Reads some chunks back from storage. Little at a time, so the movie can go on meanwhile.
  async check(from: number) {
    remember()
    const to = Math.min(from + 8, sums.length),
      bad: number[] = []
    for (let i = from; i < to; i++) {
      const at = i * chunk,
        sum = await crypto.subtle.digest('SHA-256', fetchBytes(at, Math.min(chunk, size - at)))
      if (sums[i] && hex(new Uint8Array(sum)) === hex(sums[i]!)) continue
      sums[i] = undefined
      bad.push(i)
    }
    return { bad, next: to < sums.length ? to : null }
  },
  // The SHA-256 of all chunk sums in order, which the PC calculates from its own file.
  async digest() {
    const all = new Uint8Array(sums.length * 32)
    sums.forEach((sum, i) => all.set(sum!, i * 32))
    return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', all)))
  },
  seal() {
    remember()
    map!.write(new Uint8Array([1]), { at: HEAD - 1 })
    map!.flush()
  },
  // The page can open the file only after this gives up its lock. The answer lists the stored
  // parts in movie order, joined where they touch.
  release() {
    shut()
    const parts: { from: number; to: number }[] = []
    slots.forEach((slot, i) => {
      const from = slot * chunk,
        to = from + Math.min(chunk, size - i * chunk),
        last = parts.at(-1)
      if (last?.to === from) last.to = to
      else parts.push({ from, to })
    })
    return parts
  },
  close: shut,
  async remove() {
    unsaved = []
    shut()
    await erase()
  },
}
export type Commands = typeof commands

// Strictly one after another, so a slow write can never overtake a later question.
let queue = Promise.resolve()
self.onmessage = ({ data }: MessageEvent) => {
  queue = queue.then(async () => {
    if (data instanceof ArrayBuffer)
      return receive(data).catch((err) =>
        post({ event: 'broken', name: err?.name, detail: String(err?.message) }),
      )
    try {
      const value = await (commands as any)[data.name](data.input)
      post({ id: data.id, value }, value?.bytes ? [value.bytes.buffer] : [])
    } catch (err: any) {
      post({
        id: data.id,
        error: { name: err?.name, message: String(err?.message), problem: err?.problem },
      })
    }
  })
}
