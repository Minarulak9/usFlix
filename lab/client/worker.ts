// Owns the movie file in the browser's private storage. Everything heavy happens here: checking,
// writing, reading and building segments. The page itself only passes messages.
import { locate, MovieError, parse, type Index, type Track } from '../media/index.ts'
import { initialization, mime, piece, ranges, segment, startAt } from '../media/fragment.ts'
import { hex, read } from '../shared/wire.ts'
import { FILE_NAME } from './names.ts'

type Need = { need: number[] }
const post = (message: unknown, transfer: Transferable[] = []) =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(message, transfer)

let handle: FileSystemSyncAccessHandle | undefined,
  size = 0,
  chunk = 0,
  sums: (Uint8Array | undefined)[] = [],
  // Where each chunk is in storage. Chunks are kept in the order they arrive: writing far into an
  // empty file makes Windows fill everything before it first, which can take half a minute.
  slots = new Int32Array(0),
  used = 0,
  index: Index | undefined,
  sequence = 0

function write(bytes: Uint8Array, at: number) {
  for (let done = 0; done < bytes.length; ) {
    const n = handle!.write(bytes.subarray(done) as Uint8Array<ArrayBuffer>, { at: at + done })
    // Some browsers report a full disk as a short write.
    if (!n) throw new DOMException('Storage is full', 'QuotaExceededError')
    done += n
  }
}
function fetchBytes(at: number, length: number) {
  const out = new Uint8Array(length)
  for (let done = 0; done < length; ) {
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
    write(bytes, used * chunk)
    slots[p.index] = used++
    sums[p.index] = sum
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
  for (let i = from; i < t.count && t.times[i] < end; ) {
    const span = piece(t, i)
    for (const r of ranges(t, span)) missing(r.at, r.length, into)
    i = span.to
  }
}

const commands = {
  async open(movie: { size: number; chunk: number }) {
    handle?.close()
    handle = undefined
    const { quota = 0, usage = 0 } = await navigator.storage.estimate()
    const folder = await navigator.storage.getDirectory()
    await folder.removeEntry(FILE_NAME).catch(() => {})
    if (quota && quota - usage < movie.size * 1.05) throw new DOMException('Not enough space', 'QuotaExceededError')
    handle = await (await folder.getFileHandle(FILE_NAME, { create: true })).createSyncAccessHandle()
    // Claims the whole size now. Private windows can promise space they do not have, and that
    // should fail here instead of halfway through the movie.
    const count = Math.ceil(movie.size / movie.chunk)
    handle.truncate(count * movie.chunk)
    ;({ size, chunk } = movie)
    sums = Array(count)
    slots = new Int32Array(count).fill(-1)
    used = 0
    index = undefined
    current = -1
    part = undefined
    return { free: quota - usage }
  },
  // Finds and reads the movie's index, or says which chunks it needs for that.
  index(): Need | { duration: number; tracks: { kind: 'video' | 'audio'; mime: string }[] } {
    if (!index) {
      let wanted = new Set<number>()
      const place = locate({
        size,
        read: (at, length) => ((wanted = missing(at, length)).size ? null : fetchBytes(at, length)),
      })
      if ('at' in place) wanted = missing(place.at, place.length)
      if (wanted.size) return { need: [...wanted] }
      if ('need' in place) return { need: [] }
      index = parse(fetchBytes(place.at, place.length))
    }
    return { duration: index.duration, tracks: index.tracks.map((t) => ({ kind: t.kind, mime: mime(t) })) }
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
  // Reads everything back from storage and compares it with the file on the PC.
  async verify() {
    handle!.flush()
    const all = new Uint8Array(sums.length * 32)
    for (let i = 0; i < sums.length; i++) {
      if (!sums[i]) throw Error('Not complete')
      const at = i * chunk
      const sum = await crypto.subtle.digest('SHA-256', fetchBytes(at, Math.min(chunk, size - at)))
      all.set(new Uint8Array(sum), i * 32)
    }
    return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', all)))
  },
  // The page can open the file only after this gives up its lock. The answer lists the stored
  // parts in movie order, joined where they touch.
  release() {
    handle?.flush()
    handle?.close()
    handle = undefined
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
  async remove() {
    commands.release()
    await (await navigator.storage.getDirectory()).removeEntry(FILE_NAME).catch(() => {})
  },
  // Writes scattered blocks and reads them back in another order.
  async storage(megabytes: number) {
    const folder = await navigator.storage.getDirectory(),
      name = 'lab-storage',
      h = await (await folder.getFileHandle(name, { create: true })).createSyncAccessHandle(),
      block = new Uint8Array(2 ** 20),
      order = Array.from({ length: megabytes }, (_, i) => (i * 7) % megabytes)
    try {
      const fill = (i: number) => {
        for (let n = 0; n < block.length; n += 4096) block[n] = (i * 31 + n / 4096) & 255
      }
      let from = performance.now()
      for (const i of order) {
        fill(i)
        if (h.write(block, { at: i * block.length }) !== block.length) throw Error('Short write')
      }
      h.flush()
      const writing = performance.now() - from,
        got = new Uint8Array(block.length)
      from = performance.now()
      for (const i of order.toReversed()) {
        fill(i)
        h.read(got, { at: i * block.length })
        for (let n = 0; n < block.length; n += 4096) if (got[n] !== block[n]) throw Error('Different bytes')
      }
      const speed = (ms: number) => Math.round((megabytes * 1000) / Math.max(ms, 1))
      return { write: speed(writing), read: speed(performance.now() - from) }
    } finally {
      h.close()
      await folder.removeEntry(name)
    }
  },
}
export type Commands = typeof commands

// Strictly one after another, so a slow write can never overtake a later question.
let queue = Promise.resolve()
self.onmessage = ({ data }: MessageEvent) => {
  queue = queue.then(async () => {
    if (data instanceof ArrayBuffer)
      return receive(data).catch((err) => post({ event: 'broken', name: err?.name, detail: String(err?.message) }))
    try {
      const value = await (commands as any)[data.name](data.input)
      post({ id: data.id, value }, value?.bytes ? [value.bytes.buffer] : [])
    } catch (err: any) {
      post({ id: data.id, error: { name: err?.name, message: String(err?.message), problem: err?.problem } })
    }
  })
}
