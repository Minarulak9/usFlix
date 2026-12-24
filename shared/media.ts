// Reads the index of an ordinary MP4 into compact arrays. A two-hour movie has about half a
// million samples, so one object per sample would cost a phone well over 100 MB.
export type Track = {
  id: number
  kind: 'video' | 'audio'
  codec: string
  timescale: number
  // Seconds added to the file's own timestamps, from the edit list.
  shift: number
  count: number
  offsets: Float64Array
  sizes: Uint32Array
  // Decode times, with one extra entry for the end of the last sample.
  times: Float64Array
  // Presentation time minus decode time.
  delays: Int32Array | null
  // Samples that can start playback, or null when all can.
  keys: Uint32Array | null
  // Boxes reused unchanged when building segments.
  boxes: {
    tkhd: Uint8Array
    mdhd: Uint8Array
    hdlr: Uint8Array
    media: Uint8Array
    dinf: Uint8Array
    stsd: Uint8Array
  }
}
export type Index = { duration: number; mvhd: Uint8Array; tracks: Track[] }
export type Problem = 'damaged' | 'fragmented' | 'unsupported'
export class MovieError extends Error {
  problem: Problem
  constructor(problem: Problem, detail: string) {
    super(detail)
    this.problem = problem
  }
}
const damaged = (detail: string) => new MovieError('damaged', detail)

type Box = { type: string; start: number; body: number; end: number }
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const four = (v: DataView, at: number) =>
  String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3))
const big = (v: DataView, at: number) => v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4)

export type Reader = {
  size: number
  // Returns null while the bytes have not arrived.
  read(at: number, length: number): Uint8Array | null
}
export type Located = { at: number; length: number } | { need: { at: number; length: number } }
const MAX_INDEX = 128 * 2 ** 20
// Walks the top-level boxes. It jumps over the movie data, so an index at the end of the file
// is found after two small requests.
export function locate(file: Reader): Located {
  let at = 0
  while (at + 8 <= file.size) {
    const length = Math.min(16, file.size - at)
    const head = file.read(at, length)
    if (!head) return { need: { at, length } }
    const v = view(head),
      type = four(v, 4)
    if (!/^[\x20-\x7e\xa9]{4}$/.test(type)) throw damaged('not an MP4 file')
    let size = v.getUint32(0)
    if (size === 1 && length === 16) size = big(v, 8)
    else if (size === 0) size = file.size - at
    if (size < 8 || at + size > file.size) throw damaged('box ' + type + ' does not fit')
    if (type === 'moof') throw new MovieError('fragmented', 'the file has no single index')
    if (type === 'moov') {
      if (size > MAX_INDEX) throw damaged('the index is too large')
      return { at, length: size }
    }
    at += size
  }
  throw damaged('no index')
}

function* children(b: Uint8Array, from = 0, to = b.length): Generator<Box> {
  const v = view(b)
  for (let at = from; at + 8 <= to;) {
    let size = v.getUint32(at),
      body = at + 8
    if (size === 1 && at + 16 <= to) {
      size = big(v, at + 8)
      body += 8
    } else if (size === 0) size = to - at
    if (size < body - at || at + size > to) throw damaged('broken box')
    yield { type: four(v, at + 4), start: at, body, end: at + size }
    at += size
  }
}
function find(b: Uint8Array, box: Box, ...path: string[]): Box | undefined {
  let current: Box | undefined = box
  for (const type of path) {
    const parent: Box = current
    current = undefined
    for (const child of children(b, parent.body, parent.end))
      if (child.type === type) {
        current = child
        break
      }
    if (!current) return
  }
  return current
}
function need(b: Uint8Array, box: Box, ...path: string[]) {
  const found = find(b, box, ...path)
  if (!found) throw damaged('missing ' + path.join('/'))
  return found
}
// A full box holding a table: its entry count, checked against the space that is really there.
function table(b: Uint8Array, box: Box, entry: number, skip = 0) {
  const v = view(b),
    first = box.body + 8 + skip
  if (first > box.end) throw damaged('short ' + box.type)
  const count = v.getUint32(first - 4)
  if (first + count * entry > box.end) throw damaged('short ' + box.type)
  return { v, first, count }
}

export function parse(moov: Uint8Array): Index {
  try {
    return build(moov)
  } catch (err) {
    // A field outside its box means the file is broken, not the app.
    throw err instanceof RangeError ? damaged('short index') : err
  }
}
function build(b: Uint8Array): Index {
  const root: Box = { type: '', start: 0, body: 0, end: b.length }
  const moov = need(b, root, 'moov'),
    mvhd = need(b, moov, 'mvhd')
  if (find(b, moov, 'mvex')) throw new MovieError('fragmented', 'the file is already fragmented')
  const v = view(b)
  const movieScale = v.getUint32(mvhd.body + (v.getUint8(mvhd.body) ? 20 : 12))
  if (!movieScale) throw damaged('no timescale')
  const tracks: Track[] = []
  for (const box of children(b, moov.body, moov.end)) {
    if (box.type !== 'trak') continue
    const track = readTrack(b, box, movieScale)
    // The first of each kind, like the browser's own player.
    if (track && !tracks.some((t) => t.kind === track.kind)) tracks.push(track)
  }
  if (!tracks.some((t) => t.kind === 'video')) throw new MovieError('unsupported', 'no picture')
  const duration = Math.max(...tracks.map((t) => t.times[t.count] / t.timescale + t.shift))
  return { duration, mvhd: b.slice(mvhd.start, mvhd.end), tracks }
}

function readTrack(b: Uint8Array, trak: Box, movieScale: number): Track | null {
  const v = view(b)
  const hdlr = need(b, trak, 'mdia', 'hdlr'),
    handler = four(v, hdlr.body + 8)
  if (handler !== 'vide' && handler !== 'soun') return null
  const kind = handler === 'vide' ? 'video' : 'audio'
  const tkhd = need(b, trak, 'tkhd'),
    mdhd = need(b, trak, 'mdia', 'mdhd'),
    minf = need(b, trak, 'mdia', 'minf'),
    stbl = need(b, minf, 'stbl'),
    stsd = need(b, stbl, 'stsd')
  const id = v.getUint32(tkhd.body + (v.getUint8(tkhd.body) ? 20 : 12)),
    timescale = v.getUint32(mdhd.body + (v.getUint8(mdhd.body) ? 20 : 12))
  if (!timescale) throw damaged('no timescale')

  // Sizes
  const stsz = find(b, stbl, 'stsz')
  if (!stsz) throw new MovieError('unsupported', 'compact sample sizes')
  const same = v.getUint32(stsz.body + 4),
    count = v.getUint32(stsz.body + 8)
  if (!count) return null
  if (count > 20_000_000) throw damaged('too many samples')
  const sizes = new Uint32Array(count)
  if (same) sizes.fill(same)
  else {
    const t = table(b, stsz, 4, 4)
    for (let i = 0; i < count; i++) sizes[i] = v.getUint32(t.first + i * 4)
  }

  // Positions
  const wide = find(b, stbl, 'co64'),
    stco = wide ?? need(b, stbl, 'stco'),
    places = table(b, stco, wide ? 8 : 4),
    runs = table(b, need(b, stbl, 'stsc'), 12)
  const offsets = new Float64Array(count)
  let sample = 0
  for (let r = 0; r < runs.count && sample < count; r++) {
    const at = runs.first + r * 12,
      last = r + 1 < runs.count ? v.getUint32(at + 12) - 1 : places.count,
      each = v.getUint32(at + 4)
    if (v.getUint32(at + 8) !== 1) throw new MovieError('unsupported', 'the format changes midway')
    if (last > places.count) throw damaged('stsc')
    for (let c = v.getUint32(at) - 1; c < last && sample < count; c++) {
      let place = wide ? big(v, places.first + c * 8) : v.getUint32(places.first + c * 4)
      for (let i = 0; i < each && sample < count; i++) {
        offsets[sample] = place
        place += sizes[sample++]
      }
    }
  }
  if (sample !== count) throw damaged('samples without a position')

  // Times
  const times = new Float64Array(count + 1),
    stts = table(b, need(b, stbl, 'stts'), 8)
  let time = 0
  sample = 0
  for (let r = 0; r < stts.count; r++) {
    const delta = v.getUint32(stts.first + r * 8 + 4)
    for (let n = v.getUint32(stts.first + r * 8); n > 0 && sample < count; n--) {
      times[sample++] = time
      time += delta
    }
  }
  if (sample !== count) throw damaged('samples without a time')
  times[count] = time
  let delays: Int32Array | null = null
  const ctts = find(b, stbl, 'ctts')
  if (ctts) {
    delays = new Int32Array(count)
    const t = table(b, ctts, 8)
    sample = 0
    for (let r = 0; r < t.count && sample < count; r++) {
      const n = v.getUint32(t.first + r * 8)
      // Version 0 is unsigned on paper, but common writers store negative values in it.
      delays.fill(v.getInt32(t.first + r * 8 + 4), sample, sample + n)
      sample = Math.min(count, sample + n)
    }
  }
  let keys: Uint32Array | null = null
  const stss = find(b, stbl, 'stss')
  if (stss) {
    const t = table(b, stss, 4)
    keys = new Uint32Array(t.count)
    for (let i = 0; i < t.count; i++) {
      keys[i] = v.getUint32(t.first + i * 4) - 1
      if (keys[i] >= count || (i && keys[i] <= keys[i - 1])) throw damaged('stss')
    }
    if (!keys.length) throw new MovieError('unsupported', 'no keyframes')
  }
  const cut = (box: Box) => b.slice(box.start, box.end)
  return {
    id,
    kind,
    codec: codecOf(b, stsd),
    timescale,
    shift: shiftOf(b, trak, movieScale, timescale),
    count,
    offsets,
    sizes,
    times,
    delays,
    keys,
    boxes: {
      tkhd: cut(tkhd),
      mdhd: cut(mdhd),
      hdlr: cut(hdlr),
      media: cut(need(b, minf, kind === 'video' ? 'vmhd' : 'smhd')),
      dinf: cut(need(b, minf, 'dinf')),
      stsd: cut(stsd),
    },
  }
}

// Encoders use an edit list to hide the B-frame delay and the silence before AAC sound.
// Ignoring it would put picture and sound a few hundredths of a second apart.
function shiftOf(b: Uint8Array, trak: Box, movieScale: number, timescale: number) {
  const elst = find(b, trak, 'edts', 'elst')
  if (!elst) return 0
  const v = view(b),
    long = v.getUint8(elst.body) === 1,
    entry = long ? 20 : 12,
    t = table(b, elst, entry)
  let delay = 0,
    start = -1
  for (let i = 0; i < t.count; i++) {
    const at = t.first + i * entry,
      length = long ? big(v, at) : v.getUint32(at),
      media = long ? Number(v.getBigInt64(at + 8)) : v.getInt32(at + 4)
    if (media === -1 && start < 0) delay += length / movieScale
    else if (media >= 0 && start < 0) start = media
    else throw new MovieError('unsupported', 'more than one edit')
  }
  return delay - Math.max(start, 0) / timescale
}

const hex = (n: number) => n.toString(16).padStart(2, '0')
function codecOf(b: Uint8Array, stsd: Box) {
  const v = view(b),
    [entry] = [...children(b, stsd.body + 8, stsd.end)]
  if (!entry) throw damaged('stsd')
  if (entry.type === 'avc1' || entry.type === 'avc3') {
    for (const box of children(b, entry.body + 78, entry.end))
      if (box.type === 'avcC')
        return entry.type + '.' + [1, 2, 3].map((i) => hex(v.getUint8(box.body + i))).join('')
    throw damaged('avcC')
  }
  if (entry.type === 'mp4a') {
    for (const box of children(b, entry.body + 28, entry.end))
      if (box.type === 'esds') return 'mp4a.' + esds(b.subarray(box.body + 4, box.end))
    throw damaged('esds')
  }
  // Anything else keeps its own name, and the browser says whether it can play it.
  return entry.type
}
function esds(b: Uint8Array) {
  let at = 0
  const open = () => {
    const tag = b[at++]
    while (b[at++] & 0x80);
    return tag
  }
  if (open() !== 3) throw damaged('esds')
  const flags = b[at + 2]
  at += 3 + (flags & 0x80 ? 2 : 0) + (flags & 0x20 ? 2 : 0)
  if (flags & 0x40) at += b[at] + 1
  if (open() !== 4) throw damaged('esds')
  const type = b[at]
  if (type !== 0x40) return hex(type)
  at += 13
  if (open() !== 5) throw damaged('esds')
  const object = b[at] >> 3
  return '40.' + (object === 31 ? 32 + (((b[at] & 7) << 3) | (b[at + 1] >> 5)) : object)
}
