import assert from 'node:assert/strict'
import { test } from 'node:test'
import { neat } from '../shared/title.ts'

test('file names become readable titles', () => {
  for (const [name, title] of [
    [
      'Quiet.Harbour.2017.1080p.10Bit.BluRay.Hindi.5.1-English.5.1.HEVC.x265-Group.Ms',
      'Quiet Harbour (2017)',
    ],
    ['Night.Train.2049.2017.2160p.WEB-DL', 'Night Train 2049 (2017)'],
    ['1917.2019.1080p.BluRay', '1917 (2019)'],
    ['Some_Show_S01E02_720p_WEBRip', 'Some Show S01E02'],
    ['Rainy Day (2011) [1080p]', 'Rainy Day (2011)'],
    ['Rainy.Day.x264-Group', 'Rainy Day'],
  ])
    assert.equal(neat(name), title)
})
test('a name written by hand stays', () => {
  for (const name of [
    'After Sundown',
    'My holiday film.v2 front',
    'Summer 2019',
    'minute',
    'front.v2',
    '1080p',
  ])
    assert.equal(neat(name), name)
})
