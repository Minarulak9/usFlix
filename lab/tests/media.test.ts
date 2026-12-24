import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { closeSync, fstatSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { after, test } from 'node:test'
import * as MP4Box from 'mp4box'
import { locate, MovieError, parse, type Index, type Reader, type Track } from '../media/index.ts'
import { initialization, piece, ranges, segment, startAt } from '../media/fragment.ts'

const clips = 'data/lab/fixtures/',
  tools = (process.env.USFLIX_TOOLS ?? join(homedir(), 'usflix-tools')) + '/ffmpeg/',
  temp = mkdtempSync(join(tmpdir(), 'usflix-lab-'))
after(() => rmSync(temp, { recursive: true, force: true }))

function open(name: string) {
  const fd = openSync(clips + name, 'r'),
    touched: number[] = []
  const file = {
    size: fstatSync(fd).size,
    touched,
    read(at: number, length: number) {
      touched.push(length)
      const out = new Uint8Array(length)
      assert.equal(readSync(fd, out, 0, length, at), length)
      return out
    },
    close: () => closeSync(fd),
  }
  return file satisfies Reader
}
function load(file: ReturnType<typeof open>) {
  const place = locate(file)
  assert('at' in place)
  return parse(file.read(place.at, place.length)!)
}

for (const name of ['front.mp4', 'end.mp4', 'vbr-longgop.mp4'])
  test(name + ': every sample agrees with MP4Box', () => {
    const file = open(name),
      index = load(file)
    // Finding the index must not read the movie itself.
    assert(file.touched.reduce((a, b) => a + b) < 2 ** 20)
    file.close()
    const box = MP4Box.createFile(true),
      all = readFileSync(clips + name)
    const bytes = all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as MP4Box.MP4BoxBuffer
    bytes.fileStart = 0
    box.appendBuffer(bytes, true)
    box.flush()
    for (const t of index.tracks) {
      const theirs = box.getTrackSamplesInfo(t.id)
      assert.equal(theirs.length, t.count)
      let key = 0
      for (let i = 0; i < t.count; i++) {
        const s = theirs[i],
          sync = t.keys ? t.keys[key] === i && !!++key : true
        const mine = [t.offsets[i], t.sizes[i], t.times[i], t.times[i] + (t.delays?.[i] ?? 0), sync]
        assert.deepEqual(mine, [s.offset, s.size, s.dts, s.cts, s.is_sync])
      }
      assert.equal(t.codec, box.getInfo().tracks.find((x) => x.id === t.id)!.codec)
    }
  })

function remux(file: ReturnType<typeof open>, index: Index, t: Track, at: number, seconds: number) {
  const out = [initialization(index, t)]
  let from = startAt(t, at),
    n = 1
  while (from < t.count && t.times[from] / t.timescale + t.shift < at + seconds) {
    const span = piece(t, from)
    out.push(segment(t, span, n++, Buffer.concat(ranges(t, span).map((r) => file.read(r.at, r.length)))))
    from = span.to
  }
  return Buffer.concat(out)
}
const run = (tool: string, ...args: string[]) =>
  execFileSync(tools + tool, ['-v', 'error', ...args], { encoding: 'utf8', maxBuffer: 2 ** 28 })

for (const name of ['front.mp4', 'end.mp4', 'vbr-longgop.mp4'])
  test(name + ': rebuilt segments decode to the same pictures and sound', () => {
    const file = open(name),
      index = load(file)
    for (const t of index.tracks) {
      const path = join(temp, name + '.' + t.kind + '.mp4')
      writeFileSync(path, remux(file, index, t, 0, 20))
      const map = t.kind === 'video' ? '0:v' : '0:a',
        hash = (input: string) =>
          run('ffmpeg.exe', '-ignore_editlist', '1', '-i', input, '-map', map, '-frames:' + map[2], '400', '-c', 'copy', '-f', 'framemd5', '-')
            .split('\n')
            .filter((l) => l && l[0] !== '#')
            .map((l) => l.split(',').at(-1)!.trim())
      const mine = hash(path)
      assert.equal(mine.length, 400)
      assert.deepEqual(mine, hash(clips + name))
      // Decoding reports errors that only comparing bytes would miss.
      assert.equal(run('ffmpeg.exe', '-i', path, '-f', 'null', '-'), '')
    }
    file.close()
  })

test('a jump starts at the right keyframe', () => {
  const file = open('vbr-longgop.mp4'),
    index = load(file),
    video = index.tracks.find((t) => t.kind === 'video')!
  file.close()
  const time = (i: number) => (video.times[i] + (video.delays?.[i] ?? 0)) / video.timescale + video.shift
  for (const at of [0, 0.01, 19.99, 20, 20.01, 63, 89.9, 5000]) {
    const i = startAt(video, at)
    assert(video.keys!.includes(i))
    assert(time(i) <= at + 1e-6, at + ' starts at ' + time(i))
    const next = video.keys!.find((k) => k > i)
    if (next !== undefined) assert(time(next) > at)
  }
  // Every sample is used exactly once, however the pieces are cut.
  for (const t of index.tracks) {
    let from = 0
    while (from < t.count) {
      const span = piece(t, from)
      assert(span.to > from)
      from = span.to
    }
    assert.equal(from, t.count)
  }
})
test('timestamps start at zero after the edit list', () => {
  const file = open('front.mp4'),
    index = load(file)
  file.close()
  assert(Math.abs(index.duration - 90) < 0.1)
  const v = index.tracks.find((t) => t.kind === 'video')!
  assert(Math.abs((v.times[0] + v.delays![0]) / v.timescale + v.shift) < 1e-6)
})
test('files that cannot be played while downloading say why', () => {
  const problem = (name: string) => {
    const file = open(name)
    try {
      load(file)
    } catch (err) {
      assert(err instanceof MovieError)
      return err.problem
    } finally {
      file.close()
    }
  }
  assert.equal(problem('damaged.mp4'), 'damaged')
  assert.equal(problem('fragmented.mp4'), 'fragmented')
  const file = open('ac3.mp4')
  assert.equal(load(file).tracks.find((t) => t.kind === 'audio')!.codec, 'ac-3')
  file.close()
})
test('a broken index never hangs or crashes with an unexpected error', () => {
  const file = open('front.mp4'),
    place = locate(file)
  assert('at' in place)
  const moov = file.read(place.at, place.length)!
  file.close()
  let seed = 1
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let i = 0; i < 1500; i++) {
    const copy = moov.slice(0, i % 5 ? moov.length : random(moov.length))
    for (let n = 0; n < 4 && copy.length; n++) copy[random(Math.min(copy.length, n ? 3000 : copy.length))] = random(256)
    try {
      parse(copy)
    } catch (err) {
      assert(err instanceof MovieError, String(err))
    }
  }
})
