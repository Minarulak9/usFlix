// Turns samples of an ordinary MP4 into the fragmented form that Media Source accepts.
// The original bytes stay untouched. Only small headers are added around them.
import type { Index, Track } from '../../shared/media.ts'

type Part = Uint8Array | number[]
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const u64 = (n: number) => [...u32(Math.floor(n / 2 ** 32)), ...u32(n % 2 ** 32)]
function box(type: string, ...parts: Part[]) {
  const size = parts.reduce((sum, p) => sum + p.length, 8),
    out = new Uint8Array(size)
  out.set(u32(size))
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  let at = 8
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const full = (type: string, version: number, flags: number, ...parts: Part[]) =>
  box(type, [version, ...u32(flags).slice(1)], ...parts)

export const mime = (t: Track) => t.kind + '/mp4; codecs="' + t.codec + '"'

export function initialization(index: Index, t: Track) {
  const { tkhd, mdhd, hdlr, media, dinf, stsd } = t.boxes
  const none = u32(0)
  const stbl = box(
    'stbl',
    stsd,
    full('stts', 0, 0, none),
    full('stsc', 0, 0, none),
    full('stsz', 0, 0, none, none),
    full('stco', 0, 0, none),
  )
  const trak = box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', media, dinf, stbl)))
  const mvex = box('mvex', full('trex', 0, 0, u32(t.id), u32(1), none, none, none))
  const ftyp = box(
    'ftyp',
    ...['iso5', '\0\0\0\0', 'iso5', 'iso6', 'mp41'].map((s) => [...s].map((c) => c.charCodeAt(0))),
  )
  const moov = box('moov', index.mvhd, trak, mvex)
  const out = new Uint8Array(ftyp.length + moov.length)
  out.set(ftyp)
  out.set(moov, ftyp.length)
  return out
}

export type Span = { from: number; to: number }
const MAX_PIECE = 4 * 2 ** 20
// The samples from one position until about one second later. Long or heavy scenes are cut
// between keyframes too, which is allowed because pieces are appended in order.
export function piece(t: Track, from: number, seconds = 1): Span {
  const end = t.times[from] + seconds * t.timescale
  let to = from,
    bytes = 0
  while (to < t.count && (to === from || (t.times[to] < end && bytes + t.sizes[to] <= MAX_PIECE)))
    bytes += t.sizes[to++]
  return { from, to }
}

// The last position at or before this moment from which playback can start.
export function startAt(t: Track, seconds: number) {
  const wanted = (seconds - t.shift) * t.timescale
  const shown = (i: number) => t.times[i] + (t.delays?.[i] ?? 0)
  const { keys } = t
  let low = 0,
    high = (keys?.length ?? t.count) - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (shown(keys ? keys[middle] : middle) <= wanted) low = middle
    else high = middle - 1
  }
  // AAC needs the frame before to decode cleanly. The player trims what is too early.
  return keys ? keys[low] : Math.max(0, low - 1)
}

// Byte ranges of the samples, joined where they touch.
export function ranges(t: Track, { from, to }: Span) {
  const out: { at: number; length: number }[] = []
  for (let i = from; i < to; i++) {
    const last = out.at(-1)
    if (last && last.at + last.length === t.offsets[i]) last.length += t.sizes[i]
    else out.push({ at: t.offsets[i], length: t.sizes[i] })
  }
  return out
}

function isKey(t: Track, i: number, hint: { at: number }) {
  if (!t.keys) return true
  while (hint.at < t.keys.length && t.keys[hint.at] < i) hint.at++
  return t.keys[hint.at] === i
}
// Builds one segment. The bytes must be the ranges above, one after another.
export function segment(t: Track, span: Span, sequence: number, bytes: Uint8Array) {
  const count = span.to - span.from,
    rows = new Uint8Array(count * 16),
    v = new DataView(rows.buffer),
    hint = { at: 0 }
  for (let n = 0; n < count; n++) {
    const i = span.from + n
    v.setUint32(n * 16, t.times[i + 1] - t.times[i])
    v.setUint32(n * 16 + 4, t.sizes[i])
    v.setUint32(n * 16 + 8, isKey(t, i, hint) ? 0x02000000 : 0x01010000)
    v.setInt32(n * 16 + 12, t.delays?.[i] ?? 0)
  }
  const build = (dataAt: number) =>
    box(
      'moof',
      full('mfhd', 0, 0, u32(sequence)),
      box(
        'traf',
        // Positions count from this moof, as Media Source requires.
        full('tfhd', 0, 0x020000, u32(t.id)),
        full('tfdt', 1, 0, u64(t.times[span.from])),
        full('trun', 1, 0x000f01, u32(count), u32(dataAt), rows),
      ),
    )
  const size = build(0).length,
    moof = build(size + 8),
    out = new Uint8Array(size + 8 + bytes.length)
  out.set(moof)
  out.set(u32(bytes.length + 8), size)
  out.set([109, 100, 97, 116], size + 4) // mdat
  out.set(bytes, size + 8)
  return out
}
