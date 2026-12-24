import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { canPick, helperPath, pickMovie, sealSync, unsealSync } from '../dist/server/native.js'

const key = 'test_only_native_key_0000',
  other = 'test_only_native_key_1111',
  needsHelper = { skip: !existsSync(helperPath) && 'Run npm run helper first' }
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'usflix-native-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
// The key file is chosen when the module loads, so each look at it is a new process.
function keys(t, helper = helperPath) {
  const dir = folder(t),
    file = join(dir, 'data', 'ngrok.key')
  const run = (code, input = '') => {
    const child = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { readFileSync } from 'node:fs'
        import { readKey, saveKey } from './dist/server/address.js'
        const input = readFileSync(0, 'utf8')
        ${code}`,
      ],
      { input, encoding: 'utf8', env: { ...process.env, USFLIX_KEY_FILE: file, USFLIX_HELPER: helper } },
    )
    assert.equal(child.status, 0, child.stderr)
    assert.equal(child.stderr, '')
    return child.stdout
  }
  return {
    file,
    dir,
    read: () => run('process.stdout.write(readKey())'),
    save: (text) => run('saveKey(input)', text),
    stored: () => readFileSync(file, 'utf8'),
    files: () => readdirSync(join(dir, 'data')),
  }
}
const missing = join(tmpdir(), 'usflix-no-helper.exe')

test('a secret opens again only when it is whole', needsHelper, () => {
  for (const text of ['', key, 'ключ 鍵\n', 'x'.repeat(4096)]) {
    const sealed = sealSync(text)
    assert.match(sealed, /^[A-Za-z0-9+/]+=*$/)
    assert.equal(unsealSync(sealed), text)
  }
  assert.equal(sealSync('x'.repeat(4097)), null)
  const bytes = Buffer.from(sealSync(key), 'base64')
  bytes[bytes.length >> 1] ^= 1
  for (const text of ['', key, bytes.toString('base64')]) assert.equal(unsealSync(text), null)
})
test('the ngrok key is protected, found again and forgotten', needsHelper, (t) => {
  const k = keys(t)
  assert.equal(k.read(), '')
  for (const text of [key, other]) {
    k.save(text)
    assert.match(k.stored(), /^dpapi:/)
    assert.ok(!k.stored().includes(text))
    assert.equal(k.read(), text)
  }
  assert.deepEqual(k.files(), ['ngrok.key'])
  k.save('')
  assert.equal(existsSync(k.file), false)
})
test('a key from an earlier version is protected in place', needsHelper, (t) => {
  const k = keys(t)
  k.save(key)
  writeFileSync(k.file, key + '\r\n')
  assert.equal(k.read(), key)
  const sealed = k.stored()
  assert.match(sealed, /^dpapi:/)
  assert.equal(k.read(), key)
  assert.equal(k.stored(), sealed)
  assert.deepEqual(k.files(), ['ngrok.key'])
})
test('a protected key that does not open is kept', needsHelper, (t) => {
  const k = keys(t)
  k.save(key)
  const damaged = k.stored().slice(0, -12)
  writeFileSync(k.file, damaged)
  assert.equal(k.read(), '')
  assert.equal(k.stored(), damaged)
})
test('without the helper the key stays plain text and works', (t) => {
  const k = keys(t, missing)
  k.save(key)
  assert.equal(k.stored(), key)
  assert.equal(k.read(), key)
  assert.equal(k.stored(), key)
  writeFileSync(k.file, 'dpapi:AAAA')
  assert.equal(k.read(), '')
  assert.equal(k.stored(), 'dpapi:AAAA')
})
test('choosing a movie reports a path, a cancel and every problem', async (t) => {
  const answer = join(folder(t), 'pick.txt'),
    before = process.env.USFLIX_PICK
  t.after(() => {
    if (before === undefined) delete process.env.USFLIX_PICK
    else process.env.USFLIX_PICK = before
  })
  delete process.env.USFLIX_PICK
  assert.equal(canPick(), existsSync(helperPath))
  process.env.USFLIX_PICK = answer
  assert.equal(canPick(), true)
  await assert.rejects(pickMovie(), { code: 'unavailable' })
  writeFileSync(answer, 'E:\\Movies\\Фильм & co.mp4\n')
  const first = pickMovie()
  await assert.rejects(pickMovie(), { code: 'busy' })
  assert.deepEqual(await first, { path: 'E:\\Movies\\Фильм & co.mp4' })
  writeFileSync(answer, '')
  assert.equal(await pickMovie(), null)
})
test('a missing helper is reported instead of crashing the server', () => {
  const env = { ...process.env, USFLIX_HELPER: missing }
  delete env.USFLIX_PICK
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { canPick, pickMovie, sealSync } from './dist/server/native.js'
      console.log(canPick())
      for (let i = 0; i < 2; i++) await pickMovie().catch((err) => console.log(err.code))
      console.log(sealSync('x'))`,
    ],
    { encoding: 'utf8', env },
  )
  assert.equal(child.stderr, '')
  assert.deepEqual(child.stdout.trim().split(/\r?\n/), ['false', 'unavailable', 'unavailable', 'null'])
})
