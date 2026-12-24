// Measures how close a whole group stays, in separate Chrome windows on this PC.
// node tests/group-sync.mjs <movie> [viewers, 2 to 8] [seconds]
// The movie must be about 25 seconds longer than the measurement.
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { desk, getReady, joinAs, press } from './helpers.mjs'

const [movie, count = '4', seconds = '30'] = process.argv.slice(2)
const port = 4360 + 2 * Number(count),
  dir = mkdtempSync(join(tmpdir(), 'usflix-group-'))
writeFileSync(join(dir, 'pick.txt'), resolve(movie))
const server = spawn(process.execPath, ['dist/server/main.js'], {
  env: {
    ...process.env,
    DESK_PORT: String(port),
    ROOM_PORT: String(port + 1),
    USFLIX_DB: ':memory:',
    USFLIX_KEY_FILE: join(dir, 'none.key'),
    USFLIX_GIFS: join(dir, 'gifs'),
    USFLIX_SURPRISES: join(dir, 'surprises'),
    USFLIX_PICK: join(dir, 'pick.txt'),
  },
  windowsHide: true,
})
const pc = desk(port)
for (let i = 0; i < 100 && !(await pc.room().catch(() => null)); i++)
  await new Promise((r) => setTimeout(r, 100))
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  await pc.post('/film/pick')
  const host = await (await browser.newContext()).newPage()
  await host.goto((await pc.post('/pc')).body.link)
  await getReady(host)
  const people = [host]
  for (let i = 1; i < +count; i++) {
    const guest = await joinAs(browser, pc, 'Guest ' + i)
    await getReady(guest, movie)
    people.push(guest)
  }
  await press(host, 'Start together')
  await host.waitForTimeout(8000)
  // Every window shares the clock of this PC, so the start time of the movie can be compared.
  const runs = await Promise.all(
    people.map((p) =>
      p.evaluate(
        (ms) =>
          new Promise((done) => {
            const v = document.querySelector('video'),
              list = [],
              end = performance.now() + ms
            let stalls = 0,
              seeks = 0
            v.addEventListener('waiting', () => stalls++)
            v.addEventListener('seeking', () => seeks++)
            const timer = setInterval(() => {
              const now = performance.timeOrigin + performance.now()
              list.push([now, v.paused || v.seeking ? null : v.currentTime - now / 1000])
              if (performance.now() > end) {
                clearInterval(timer)
                done({ list, stalls, seeks })
              }
            }, 250)
          }),
        seconds * 1000,
      ),
    ),
  )
  const length = Math.min(...runs.map((r) => r.list.length)),
    gaps = []
  let excluded = 0
  for (let i = 0; i < length; i++) {
    const at = runs.map((r) => r.list[i][1])
    if (at.includes(null)) excluded++
    else gaps.push(Math.round((Math.max(...at) - Math.min(...at)) * 1000))
  }
  gaps.sort((a, b) => a - b)
  const part = (p) => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * p))]
  console.log(
    `${count} viewers, ${gaps.length} samples: ${((100 * gaps.filter((g) => g < 200).length) / gaps.length).toFixed(1)}% under 200 ms, median ${part(0.5)} ms, 95% within ${part(0.95)} ms, worst ${gaps.at(-1)} ms`,
  )
  console.log(
    `  stalls ${runs.map((r) => r.stalls)}, corrections by seeking ${runs.map((r) => r.seeks)}, excluded samples ${excluded}`,
  )
} finally {
  await browser.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
