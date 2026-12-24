import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { HelperError, startHelper } from '../helper.ts'

const exe = process.env.USFLIX_HELPER || 'data/lab/bin/usflix-helper.exe'
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}
const gone = async (pid: number) => {
  for (let i = 0; i < 60 && alive(pid); i++) await new Promise((r) => setTimeout(r, 50))
  return !alive(pid)
}
const code = (expected: string) => (err: unknown) => err instanceof HelperError && err.code === expected

test('answers in order and never repeats a path', async () => {
  const events: string[] = [],
    h = startHelper(exe, (e) => events.push(JSON.stringify(e)))
  await assert.rejects(h.share('a', 'C:/secret folder/no.mp4'), code('failed'))
  assert.equal(await h.share('m', 'data/lab/fixtures/front.mp4'), 29709316)
  await assert.rejects(h.share('m', 'data/lab/fixtures/front.mp4'), code('taken'))
  await assert.rejects(h.answer('p', 'movie', 'other', 'v=0'), code('unknown'))
  await assert.rejects(h.answer('p', 'shell', 'm', 'v=0'), code('invalid'))
  await assert.rejects(h.close('p'), code('unknown'))
  await h.unshare('m')
  assert.equal(await h.stop(), 0)
  assert(!/secret|fixtures/.test(events.join()))
  await assert.rejects(h.close('p'), code('stopped'))
})
test('a missing helper is an error, not a crash', async () => {
  const h = startHelper('data/lab/bin/nothing.exe', () => {})
  await assert.rejects(h.share('m', 'x'), code('stopped'))
  assert.equal(await h.exited, null)
})
test('ends with its owner, even when the owner is killed', async () => {
  const owner = spawn(
    process.execPath,
    ['--input-type=module', '-e', `
      const { startHelper } = await import(${JSON.stringify(new URL('../helper.ts', import.meta.url).href)})
      const h = startHelper(${JSON.stringify(exe)}, (e) => e.ev === 'ready' && console.log(h.pid))
      setInterval(() => {}, 1000)`],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  const pid = Number(await new Promise((done) => owner.stdout.once('data', (d) => done(String(d)))))
  assert(alive(pid))
  owner.kill('SIGKILL')
  assert(await gone(pid), 'the helper is still running')
})
