// Movies that are downloaded whole, because they are not an ordinary MP4.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { kindOf, tracksOf } from '../client/download/container.ts'

const mark = [0x1a, 0x45, 0xdf, 0xa3]
const file = (doc, ...codecs) =>
  Uint8Array.from([
    ...mark,
    ...Buffer.from(doc),
    ...codecs.flatMap((c) => [0x86, 0x80 + c.length, ...Buffer.from(c), 0]),
  ])
test('the content names the kind of file', () => {
  assert.equal(kindOf(file('matroska')).ending, '.mkv')
  assert.equal(kindOf(file('webm')).type, 'video/webm')
  assert.equal(kindOf(Uint8Array.from([0, 0, 0, 24, ...Buffer.from('ftypisom')])).ending, '.mp4')
})
test('the first picture and sound are what the browser is asked about', () => {
  const mimes = (...codecs) => tracksOf(file('matroska', ...codecs)).map((t) => t.mime)
  assert.deepEqual(mimes('V_MPEG4/ISO/AVC', 'A_AAC', 'A_AC3'), [
    'video/x-matroska; codecs="avc1.640028"',
    'video/x-matroska; codecs="mp4a.40.2"',
  ])
  // No browser knows these names, so the download is refused before it begins.
  assert.equal(mimes('V_MPEGH/ISO/HEVC', 'A_AC3')[1], 'video/x-matroska; codecs="A_AC3"')
  assert.deepEqual(mimes(), ['video/x-matroska'])
})
