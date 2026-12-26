import { createHash, randomBytes } from 'node:crypto'
import { open, stat, type FileHandle } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Request, Response } from 'express'
import { neat } from '../shared/title.js'
import { locate, MovieError, parse, type Problem, type Track } from '../shared/media.js'

const SAMPLE = 32768,
  PIECE = 256 * 1024
export type FilmProblem = 'missing' | 'denied' | 'empty' | 'folder' | 'failed'
const messages: Record<FilmProblem, string> = {
  missing: 'The movie file was not found.',
  denied: 'Windows did not allow UsFlix to open the movie file.',
  empty: 'The movie file is empty.',
  folder: 'That is a folder, not a movie file.',
  failed: 'The movie file could not be read.',
}
// The original error is dropped, because Node puts the path in it.
const problem = (code: FilmProblem) => Object.assign(Error(messages[code]), { code })
const codes: Record<string, FilmProblem> = {
  ENOENT: 'missing',
  ENOTDIR: 'missing',
  EACCES: 'denied',
  EPERM: 'denied',
  EBUSY: 'denied',
  EISDIR: 'folder',
}

type Stamp = { size: bigint; mtimeNs: bigint; ino: bigint }
const sameContent = (a: Stamp, b: Stamp) => a.size === b.size && a.mtimeNs === b.mtimeNs

type Details = {
  type: string
  duration: number
  video: string
  audio: string
  width: number
  height: number
  problem: '' | Problem | 'unknown'
}

// The one movie the host chose on this PC. It is only ever read, and its path stays in here.
export class Film {
  // Names this choice. Choosing the same file again gives a new one.
  readonly version = randomBytes(16).toString('hex')
  // Part of the local address, so only the dashboard's own player can ask for the file.
  readonly token = randomBytes(32).toString('hex')
  readonly bytes: number
  readonly sample: string
  // The name of the file, and what people see instead.
  readonly named: string
  readonly suggested: string
  // Seconds, or 0 when only a player can tell. The dashboard's preview then fills it in.
  duration: number
  readonly video: string
  readonly audio: string
  readonly width: number
  readonly height: number
  readonly problem: Details['problem']
  private readonly type: string
  readonly path: string
  private readonly handle: FileHandle
  private readonly opened: Stamp
  // Some drives give no lasting file numbers. Then only size and time are compared.
  private readonly numbered: boolean
  private readonly active = new Set<Response>()
  private closing?: Promise<void>

  static async open(path: string): Promise<Film> {
    let handle: FileHandle | undefined
    try {
      handle = await open(path, 'r')
      const info = await handle.stat({ bigint: true })
      if (info.isDirectory()) throw problem('folder')
      if (!info.isFile()) throw problem('failed')
      if (!info.size) throw problem('empty')
      const there = await stat(path, { bigint: true }),
        size = Number(info.size),
        sample = await sampleOf(handle, size)
      return new Film(path, handle, info, there.ino === info.ino, sample, await inspect(handle, size))
    } catch (err: any) {
      await handle?.close().catch(() => {})
      throw err.code in messages ? err : problem(codes[err.code] ?? 'failed')
    }
  }
  private constructor(
    path: string,
    handle: FileHandle,
    opened: Stamp,
    numbered: boolean,
    sample: string,
    details: Details,
  ) {
    this.path = path
    this.handle = handle
    this.opened = opened
    this.numbered = numbered && opened.ino !== 0n
    this.bytes = Number(opened.size)
    this.sample = sample
    this.named = basename(path, extname(path)).replace(/\s+/g, ' ').trim()
    this.suggested = neat(this.named) || 'Movie'
    this.type = details.type
    this.duration = details.duration
    this.video = details.video
    this.audio = details.audio
    this.width = details.width
    this.height = details.height
    this.problem = details.problem
  }

  // The open file can outlive its name, so both are looked at.
  async check(): Promise<'ok' | 'missing' | 'changed'> {
    try {
      const [mine, there] = await Promise.all([
        this.handle.stat({ bigint: true }),
        stat(this.path, { bigint: true }),
      ])
      return sameContent(mine, this.opened) &&
        sameContent(there, this.opened) &&
        (!this.numbered || there.ino === mine.ino)
        ? 'ok'
        : 'changed'
    } catch {
      return 'missing'
    }
  }

  // Answers GET and HEAD. The caller has already checked who is asking.
  serve = async (req: Request, res: Response) => {
    if (this.closing) return void res.status(404).end()
    const etag = '"' + this.version + '"',
      ranged = req.method === 'GET' && (req.headers['if-range'] ?? etag) === etag,
      range = ranged ? rangeOf(req.headers.range, this.bytes) : null
    res.set({ 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ETag: etag })
    if (range === 'outside')
      return void res
        .status(416)
        .set('Content-Range', 'bytes */' + this.bytes)
        .end()
    const { start, end } = range ?? { start: 0, end: this.bytes - 1 }
    if (range) res.status(206).set('Content-Range', `bytes ${start}-${end}/${this.bytes}`)
    // Set without Express, which would add a character set.
    res.setHeader('Content-Type', this.type)
    res.setHeader('Content-Length', end - start + 1)
    if (req.method === 'HEAD') return void res.end()
    this.active.add(res)
    try {
      await pipeline(this.pieces(start, end), res)
    } catch {
      // The player jumped elsewhere or the drive is gone. The connection is closed either way,
      // so a cut answer never looks complete.
    } finally {
      this.active.delete(res)
    }
  }
  // Node's own file streams stay attached to the shared handle after every seek. These do not.
  private async *pieces(start: number, end: number) {
    for (let at = start; at <= end;) {
      const piece = await read(this.handle, at, Math.min(PIECE, end + 1 - at))
      yield piece
      at += piece.length
    }
  }

  // Ends running answers first. Safe to call more than once.
  close() {
    return (this.closing ??= (async () => {
      for (const res of this.active) res.destroy()
      await this.handle.close().catch(() => {})
    })())
  }
}

async function read(handle: FileHandle, at: number, length: number) {
  const out = Buffer.allocUnsafe(length)
  for (let done = 0; done < length;) {
    const { bytesRead } = await handle.read(out, done, length - done, at + done)
    if (!bytesRead) throw problem('failed')
    done += bytesRead
  }
  return out
}

// Must stay the same as inspect() in client/source.ts, which does this on a phone.
async function sampleOf(handle: FileHandle, size: number) {
  const hash = createHash('sha256')
  for (const part of [0, 0.25, 0.5, 0.75, 1]) {
    const at = Math.floor(Math.max(size - SAMPLE, 0) * part)
    hash.update(await read(handle, at, Math.min(SAMPLE, size - at)))
  }
  return hash.digest('hex')
}

async function inspect(handle: FileHandle, size: number): Promise<Details> {
  const found: Details = {
    type: 'application/octet-stream',
    duration: 0,
    video: '',
    audio: '',
    width: 0,
    height: 0,
    problem: 'unknown',
  }
  const head = await read(handle, 0, Math.min(64, size))
  // The content decides, because a wrong extension is common.
  if (head.length > 4 && head.readUInt32BE() === 0x1a45dfa3) {
    found.type = head.includes('webm') ? 'video/webm' : 'video/x-matroska'
    return found
  }
  if (!/^(ftyp|moov|mdat|free|skip|wide|pnot|styp)$/.test(head.toString('latin1', 4, 8))) return found
  // Also for MOV. Browsers refuse its own type but play the same tracks under this one.
  found.type = 'video/mp4'
  try {
    const { duration, tracks } = parse(await indexOf(handle, size))
    const track = (kind: Track['kind']) => tracks.find((t) => t.kind === kind)
    const video = track('video')!
    found.video = video.codec
    found.audio = track('audio')?.codec ?? ''
    Object.assign(found, pictureOf(video.boxes.tkhd))
    if (Number.isFinite(duration) && duration > 0) {
      found.duration = duration
      found.problem = ''
    }
  } catch (err: any) {
    // Only a failed read has a code. Any other surprise comes from a broken index.
    if (err.code) throw err
    found.problem = err instanceof MovieError ? err.problem : 'damaged'
  }
  return found
}
async function indexOf(handle: FileHandle, size: number) {
  const known = new Map<number, Buffer>()
  const file = { size, read: (at: number, _length: number) => known.get(at) ?? null }
  // Every round reads one more box header. Real files have a handful.
  while (known.size < 1000) {
    const place = locate(file)
    if ('at' in place) return read(handle, place.at, place.length)
    known.set(place.need.at, await read(handle, place.need.at, place.need.length))
  }
  throw new MovieError('damaged', 'too many boxes')
}
// The size on screen: 16.16 numbers at the end of the track header, after the matrix.
function pictureOf(tkhd: Uint8Array) {
  const v = new DataView(tkhd.buffer, tkhd.byteOffset, tkhd.byteLength),
    end = tkhd.length
  if (end < 92) return {}
  const width = Math.round(v.getUint32(end - 8) / 65536),
    height = Math.round(v.getUint32(end - 4) / 65536)
  // Phones record upright pictures sideways and add a quarter turn.
  const turned = !v.getInt32(end - 44) && v.getInt32(end - 40)
  return turned ? { width: height, height: width } : { width, height }
}

// One range of bytes. Anything malformed, and a list of ranges, means the whole file.
function rangeOf(header: string | undefined, size: number) {
  const [, from, to] = header?.trim().match(/^bytes=[ \t]*(\d*)-(\d*)$/i) ?? []
  if (!from && !to) return null
  if (!from) return Number(to) ? { start: Math.max(size - Number(to), 0), end: size - 1 } : 'outside'
  const start = Number(from)
  if (to && Number(to) < start) return null
  if (start >= size) return 'outside'
  return { start, end: to ? Math.min(Number(to), size - 1) : size - 1 }
}
