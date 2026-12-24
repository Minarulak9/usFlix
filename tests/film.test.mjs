import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openAsBlob,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { get, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { Film } from '../dist/server/film.js'

const fixtures = 'data/lab/fixtures/',
  port = 4400
let dir,
  server,
  film,
  count = 0
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'usflix-film-'))
  const app = express()
  app.get('/movie', (req, res) => film.serve(req, res))
  await new Promise((done) => (server = app.listen(port, '127.0.0.1', done)))
})
after(async () => {
  server.closeAllConnections()
  await new Promise((done) => server.close(done))
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(check, what) {
  for (let i = 0; i < 200; i++) {
    if (check()) return
    await pause(20)
  }
  assert.fail('Timed out: ' + what)
}
// Bytes that differ everywhere, so a wrong offset is always noticed.
function noise(size) {
  const out = Buffer.alloc(size)
  for (let i = 0, x = 1; i < size; i++) out[i] = (x = (x * 48271) % 2147483647) >> 8
  return out
}
function save(data, name = 'movie ' + ++count + '.mp4') {
  const path = join(dir, name)
  writeFileSync(path, data)
  return path
}
async function open(t, path) {
  const f = await Film.open(path)
  t.after(() => f.close())
  return f
}
function ask(headers = {}, method = 'GET') {
  return new Promise((done, fail) => {
    const req = request(
      { host: '127.0.0.1', port, path: '/movie', method, headers, agent: false },
      (res) => {
        const parts = []
        res.on('data', (part) => parts.push(part))
        res.on('error', fail)
        res.on('end', () =>
          done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }),
        )
      },
    ).on('error', fail)
    req.end()
  })
}

// A small MP4 with one picture and one sound track.
const u16 = (n) => [(n >> 8) & 255, n & 255]
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const box = (type, ...parts) => {
  const body = Buffer.concat(parts.map((p) => Buffer.from(p)))
  return Buffer.concat([Buffer.from(u32(body.length + 8)), Buffer.from(type, 'latin1'), body])
}
const zeros = (n) => new Array(n).fill(0)
const ONE = 65536
function track(id, handler, entry, media, { width = 0, height = 0, matrix } = {}) {
  const samples = 50
  return box(
    'trak',
    box(
      'tkhd',
      [...u32(3), ...zeros(8), ...u32(id), ...zeros(4), ...u32(2000), ...zeros(16)],
      (matrix ?? [ONE, 0, 0, 0, ONE, 0, 0, 0, 0x40000000]).flatMap(u32),
      [...u32(width * ONE), ...u32(height * ONE)],
    ),
    box(
      'mdia',
      box('mdhd', [...zeros(12), ...u32(25), ...u32(samples), ...zeros(4)]),
      box('hdlr', [...zeros(8), ...Buffer.from(handler), ...zeros(13)]),
      box(
        'minf',
        box(media, zeros(12)),
        box('dinf', zeros(8)),
        box(
          'stbl',
          box('stsd', [...zeros(4), ...u32(1)], entry),
          box('stts', [...zeros(4), ...u32(1), ...u32(samples), ...u32(1)]),
          box('stsc', [...zeros(4), ...u32(1), ...u32(1), ...u32(samples), ...u32(1)]),
          box('stsz', [...zeros(4), ...u32(10), ...u32(samples)]),
          box('stco', [...zeros(4), ...u32(1), ...u32(40)]),
        ),
      ),
    ),
  )
}
const avc = box('avc1', zeros(78), box('avcC', [1, 0x64, 0, 0x1f, 0, 0]))
const aac = box(
  'mp4a',
  zeros(28),
  box('esds', [...zeros(4), 3, 25, 0, 0, 0, 4, 17, 0x40, ...zeros(12), 5, 2, 0x12, 0x10]),
)
function mp4({ picture = { width: 640, height: 360 }, front = false, more = [] } = {}) {
  const ftyp = box('ftyp', Buffer.from('isom'), zeros(4)),
    mdat = box('mdat', noise(50000)),
    moov = box(
      'moov',
      box('mvhd', [...zeros(12), ...u32(1000), ...u32(2000), ...zeros(80)]),
      track(1, 'vide', avc, 'vmhd', picture),
      track(2, 'soun', aac, 'smhd'),
      ...more,
    )
  return Buffer.concat(front ? [ftyp, moov, mdat] : [ftyp, mdat, moov])
}

test('the sample is the same as the one a phone calculates', async (t) => {
  // The same steps as inspect() in client/source.ts.
  async function phone(file) {
    const samples = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const p = Math.floor(Math.max(file.size - 32768, 0) * f)
      return file.slice(p, p + 32768)
    })
    const bytes = await new Blob(samples).arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('')
  }
  const paths = [1, 7, 1000, 32767, 32768, 32769, 32771, 100003, 1048577].map((n) => save(noise(n)))
  if (existsSync(fixtures + 'front.mp4')) paths.push(fixtures + 'front.mp4')
  for (const path of paths) {
    const f = await open(t, path)
    assert.equal(f.bytes, statSync(path).size)
    assert.equal(f.sample, await phone(await openAsBlob(path)), f.bytes + ' bytes')
  }
})
test('a movie is described without telling its path', async (t) => {
  for (const front of [true, false]) {
    const f = await open(t, save(mp4({ front }), '  My   holiday\u00a0 film.v2 ' + front + '.mp4'))
    assert.equal(f.suggested, 'My holiday film.v2 ' + front)
    assert.deepEqual(
      [f.duration, f.video, f.audio, f.width, f.height, f.problem],
      [2, 'avc1.64001f', 'mp4a.40.2', 640, 360, ''],
    )
    assert.match(f.version, /^[0-9a-f]{32}$/)
    assert.match(f.token, /^[0-9a-f]{64}$/)
  }
  const path = save(mp4()),
    [a, b] = [await open(t, path), await open(t, path)]
  assert.equal(a.sample, b.sample)
  assert.notEqual(a.version, b.version)
  assert.notEqual(a.token, b.token)
})
test('an upright phone video keeps its shape', async (t) => {
  const matrix = [0, ONE, 0, -ONE, 0, 0, 0, 0, 0x40000000]
  const f = await open(t, save(mp4({ picture: { width: 1920, height: 1080, matrix } })))
  assert.deepEqual([f.width, f.height], [1080, 1920])
})
test('files without a usable index still open and say why', async (t) => {
  const whole = mp4(),
    ebml = (type) =>
      Buffer.concat([
        Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x88]),
        Buffer.from(type),
        noise(99),
      ])
  for (const [data, name, problem, type] of [
    [whole.subarray(0, 30000), 'cut.mp4', 'damaged', 'video/mp4'],
    [mp4({ more: [box('mvex', zeros(8))] }), 'mvex.mp4', 'fragmented', 'video/mp4'],
    [
      Buffer.concat([box('ftyp', zeros(8)), box('moof', zeros(8))]),
      'moof.mp4',
      'fragmented',
      'video/mp4',
    ],
    [Buffer.concat(Array(3000).fill(box('free'))), 'many.mp4', 'damaged', 'video/mp4'],
    [ebml('matroska'), 'film.mkv', 'unknown', 'video/x-matroska'],
    [ebml('webm'), 'film.webm', 'unknown', 'video/webm'],
    // The content counts, not the name.
    [ebml('matroska'), 'renamed.mp4', 'unknown', 'video/x-matroska'],
    [noise(500), 'noise.mp4', 'unknown', 'application/octet-stream'],
    [Buffer.from('x'), 'tiny.mov', 'unknown', 'application/octet-stream'],
  ]) {
    film = await open(t, save(data, name))
    assert.deepEqual([film.problem, film.duration, film.width], [problem, 0, 0], name)
    assert.equal((await ask({}, 'HEAD')).headers['content-type'], type, name)
  }
})
test('a broken index never stops the server', async (t) => {
  const whole = mp4({ front: true }),
    rough = noise(3000)
  for (let i = 0; i < 300; i++) {
    const bad = Buffer.from(whole)
    bad[16 + ((rough[i * 2] * 256 + rough[i * 2 + 1]) % 1200)] = rough[i + 700]
    const f = await Film.open(save(bad, 'bad.mp4'))
    assert.ok(['', 'damaged', 'unsupported', 'fragmented', 'unknown'].includes(f.problem))
    assert.ok(Number.isFinite(f.duration) && f.duration >= 0)
    await f.close()
  }
})
test('the lab movies are recognised', { skip: !existsSync(fixtures) && 'No fixtures' }, async (t) => {
  for (const [name, problem, sound] of [
    ['front.mp4', '', /^mp4a\.40\.2$/],
    ['end.mp4', '', /^mp4a\.40\.2$/],
    ['ac3.mp4', '', /^ac-3$/],
    ['fragmented.mp4', 'fragmented', /^$/],
    ['damaged.mp4', 'damaged', /^$/],
  ]) {
    if (!existsSync(fixtures + name)) continue
    const f = await open(t, fixtures + name)
    assert.equal(f.problem, problem, name)
    assert.match(f.audio, sound, name)
    assert.equal(f.duration > 60 && f.width > 0, !problem, name)
  }
})
test('a file that cannot be opened gives a code and no path', async () => {
  mkdirSync(join(dir, 'secret folder.mp4'))
  for (const [path, code] of [
    [join(dir, 'secret nothing.mp4'), 'missing'],
    [join(dir, 'secret nowhere', 'a.mp4'), 'missing'],
    [join(dir, 'secret folder.mp4'), 'folder'],
    [save('', 'secret empty.mp4'), 'empty'],
    [join(dir, 'secret\0.mp4'), 'failed'],
  ])
    await assert.rejects(Film.open(path), (err) => {
      assert.equal(err.code, code)
      assert.ok(!(err.stack + JSON.stringify(err)).includes('secret'))
      return true
    })
})
test('ranges follow the HTTP rules', async (t) => {
  const data = noise(700001),
    size = data.length
  film = await open(t, save(data, 'private name.mp4'))
  const whole = await ask()
  assert.equal(whole.status, 200)
  assert.ok(whole.body.equals(data))
  assert.equal(whole.headers['content-length'], String(size))
  assert.equal(whole.headers['accept-ranges'], 'bytes')
  assert.equal(whole.headers['cache-control'], 'no-store')
  assert.equal(whole.headers['content-range'], undefined)
  assert.ok(!JSON.stringify(whole.headers).includes('private'))
  assert.ok(!JSON.stringify(whole.headers).includes(film.token))

  for (const [range, start, end] of [
    ['bytes=0-0', 0, 0],
    ['bytes=0-', 0, size - 1],
    ['bytes=1000-300000', 1000, 300000],
    ['bytes=262143-262144', 262143, 262144],
    [`bytes=${size - 1}-`, size - 1, size - 1],
    [`bytes=5-${size * 10}`, 5, size - 1],
    ['bytes=-1', size - 1, size - 1],
    ['bytes=-500', size - 500, size - 1],
    [`bytes=-${size * 2}`, 0, size - 1],
    ['Bytes=7-9', 7, 9],
    ['bytes=3-' + '9'.repeat(400), 3, size - 1],
  ]) {
    const part = await ask({ range })
    assert.equal(part.status, 206, range)
    assert.equal(part.headers['content-range'], `bytes ${start}-${end}/${size}`)
    assert.equal(part.headers['content-length'], String(end - start + 1))
    assert.ok(part.body.equals(data.subarray(start, end + 1)), range)
  }
  for (const range of [`bytes=${size}-`, 'bytes=-0', `bytes=${'9'.repeat(400)}-`]) {
    const none = await ask({ range })
    assert.deepEqual([none.status, none.body.length], [416, 0], range)
    assert.equal(none.headers['content-range'], 'bytes */' + size)
  }
  for (const range of [
    'bytes=-',
    'bytes=9-3',
    'bytes=a-b',
    'bytes=0x1-',
    'items=0-5',
    'bytes=0-1,5-6',
    'bytes 0-5',
  ]) {
    const all = await ask({ range })
    assert.deepEqual([all.status, all.body.length], [200, size], range)
  }
  const head = await ask({ range: 'bytes=0-9' }, 'HEAD')
  assert.deepEqual(
    [head.status, head.headers['content-length'], head.body.length],
    [200, String(size), 0],
  )
  // A part is only sent for the movie the player already knows.
  const { etag } = whole.headers
  assert.equal((await ask({ range: 'bytes=0-9', 'if-range': etag })).status, 206)
  assert.equal((await ask({ range: 'bytes=0-9', 'if-range': '"old"' })).status, 200)
})
test('jumping around leaves nothing behind and a slow player is not overfed', async (t) => {
  const warnings = [],
    warn = (w) => warnings.push(w)
  process.on('warning', warn)
  t.after(() => process.off('warning', warn))
  film = await open(t, save(noise(40 * 2 ** 20)))
  for (let round = 0; round < 10; round++)
    await Promise.all(
      Array.from(
        { length: 8 },
        (_, i) =>
          new Promise((done) => {
            const headers = { range: `bytes=${(round * 8 + i) * 300000}-` }
            const req = get(
              { host: '127.0.0.1', port, path: '/movie', headers, agent: false },
              (res) => {
                res.on('error', () => {})
                res.once('data', () => req.destroy())
              },
            )
            req.on('error', () => {})
            req.on('close', done)
          }),
      ),
    )
  await until(() => film.active.size === 0, 'every answer ends')
  assert.equal(film.handle.listenerCount('close'), 0)

  let asked = 0
  const read = film.handle.read.bind(film.handle)
  film.handle.read = (...args) => ((asked += args[2]), read(...args))
  let waiting
  const req = get({ host: '127.0.0.1', port, path: '/movie', agent: false }, (res) => {
    res.on('error', () => {})
    res.pause()
    waiting = res
  })
  req.on('error', () => {})
  await pause(500)
  assert.ok(asked > 0 && asked < 20 * 2 ** 20, asked + ' bytes were read')

  // Closing ends the waiting answer too, and can be repeated.
  assert.equal(film.active.size, 1)
  const closed = new Promise((done) => req.on('close', done))
  await Promise.all([film.close(), film.close()])
  waiting.resume()
  await closed
  assert.equal(waiting.complete, false)
  await film.close()
  await until(() => film.active.size === 0, 'the waiting answer ends')
  assert.equal((await ask()).status, 404)
  assert.equal(await film.check(), 'missing')
  assert.deepEqual(warnings, [])
})
test('a file cut short during playback never looks complete', async (t) => {
  const path = save(noise(500000))
  film = await open(t, path)
  writeFileSync(path, noise(1000))
  await assert.rejects(ask())
  assert.equal((await ask({ range: 'bytes=0-99' })).body.length, 100)
})
test('a removed, replaced or edited file is noticed', async (t) => {
  const data = noise(5000)
  const edited = save(data),
    a = await open(t, edited)
  assert.equal(await a.check(), 'ok')
  appendFileSync(edited, 'x')
  assert.equal(await a.check(), 'changed')

  const touched = save(data),
    b = await open(t, touched)
  utimesSync(touched, new Date(), new Date(Date.now() - 60000))
  assert.equal(await b.check(), 'changed')

  const gone = save(data),
    c = await open(t, gone)
  rmSync(gone)
  assert.equal(await c.check(), 'missing')

  // The same size and time in another file.
  const old = save(data),
    when = new Date(1700000000000)
  utimesSync(old, when, when)
  const d = await open(t, old)
  renameSync(old, old + '.old')
  assert.equal(await d.check(), 'missing')
  writeFileSync(old, noise(5000).reverse())
  utimesSync(old, when, when)
  assert.equal(await d.check(), 'changed')
  rmSync(old)
  renameSync(old + '.old', old)
  assert.equal(await d.check(), 'ok')
  assert.equal(
    d.sample,
    createHash('sha256')
      .update(Buffer.concat(Array(5).fill(data)))
      .digest('hex'),
  )
})
