import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { LINK_LIMIT, readLink, siteName, sites } from '../dist/shared/sites.js'
import { serve, until } from './server.mjs'

test('only a complete web address becomes a link', () => {
  const mega = 'https://mega.nz/file/AbCd#the-key_of-the-file'
  assert.deepEqual(readLink('  ' + mega + '\n'), { link: mega })
  assert.deepEqual(readLink('gofile.io/d/abc'), { link: 'https://gofile.io/d/abc' })
  for (const text of [
    ...[undefined, 5, '', ' ', 'movie', 'two words.com/a', 'http://gofile.io/d/a'],
    ...['javascript:alert(1)', 'data:text/html,x', 'file:///C:/movie.mp4', 'https://localhost/a'],
    ...['https://127.0.0.1/a', 'https://[::1]/a', 'https://mega.nz@evil.example/a'],
    'https://gofile.io/' + 'a'.repeat(LINK_LIMIT),
  ])
    assert.deepEqual(readLink(text), { error: 'link' }, String(text))
  for (const { url } of sites) assert.deepEqual(readLink(url), { error: 'start' })
})
test('a site is named only when the address really is its own', () => {
  assert.equal(siteName('https://www.mediafire.com/file/a'), 'MediaFire')
  assert.equal(siteName('https://drive.google.com/file/d/a'), 'Google Drive')
  assert.equal(siteName('https://notmega.nz/a'), 'notmega.nz')
  assert.equal(siteName('https://mega.nz.evil.example/a'), 'mega.nz.evil.example')
})
test('friends get the link, and it goes away with the movie', { timeout: 20000 }, async (t) => {
  const s = await serve(t, 4500),
    link = 'https://mega.nz/file/AbCd#key',
    movie = join(s.dir, 'a.mp4')
  writeFileSync(movie, Buffer.alloc(300000, 7))
  assert.equal((await s.pc.post('/film/link', { link })).status, 409)
  async function choose() {
    await s.pc.post('/film/path', { path: movie })
    const { version } = (await s.pc.room()).film
    await s.pc.post('/film/measure', { version, duration: 60 })
  }
  await choose()
  const sam = await s.connect((await s.guest('Sam')).cookie),
    seen = () => sam.last.state?.film
  await until(seen)
  assert.equal(seen().link, undefined)
  assert.deepEqual(await s.pc.post('/film/link', { link: 'javascript:alert(1)' }), {
    status: 400,
    body: { error: 'link' },
  })
  assert.equal((await s.pc.post('/film/link', { link })).status, 204)
  await until(() => seen().link === link)
  assert(!JSON.stringify(await (await fetch(s.pc.url + '/diagnostics')).json()).includes('mega.nz'))
  // A new title keeps the link.
  await s.pc.post('/film/title', { title: 'Another title' })
  await until(() => seen().title === 'Another title' && seen().link === link)
  await s.pc.post('/film/link', { link: '' })
  await until(() => seen().link === undefined)
  await s.pc.post('/film/link', { link })
  await until(() => seen().link === link)
  await choose()
  await until(() => seen() && seen().link === undefined)
  assert.equal((await s.pc.room()).film.link, '')
})
