// Measures what an evening costs in ngrok data, with a stand-in for ngrok and simulated phones.
// node tests/ngrok-use.mjs [guests, up to 7] [seconds]
// The numbers leave out what ngrok and TLS add. Compare them with the ngrok website once.
import { rmSync } from 'node:fs'
import { brotliDecompressSync } from 'node:zlib'
import { away } from './away.mjs'

const [count = 7, seconds = 40] = process.argv.slice(2).map(Number),
  ends = [],
  t = { after: (run) => ends.unshift(run) },
  pause = (s) => new Promise((r) => setTimeout(r, s * 1000)),
  film = { sample: 'd'.repeat(64), bytes: 5e9, duration: 7200 }
try {
  const s = await away(t, 4580),
    used = async () => (await s.pc.room()).traffic
  const step = async (name, run) => {
    const a = await used()
    await run()
    await pause(0.3)
    const b = await used(),
      bytes = b.bytes - a.bytes,
      requests = b.requests - a.requests
    console.log(name.padEnd(44), (bytes / 1000).toFixed(1).padStart(8) + ' kB', requests + ' requests')
    return bytes
  }
  const headers = { 'accept-encoding': 'gzip, deflate, br' }
  const page = async () => {
    const html = (await s.ask('/')).bytes.toString(),
      paths = html.match(/\/(?:assets\/)?[^"/]+\.(?:js|css|svg)/g) ?? []
    for (const path of paths) {
      const { bytes, headers: h } = await s.ask(path, { headers })
      if (!path.endsWith('.css')) continue
      const css = h['content-encoding'] === 'br' ? brotliDecompressSync(bytes) : bytes
      for (const picture of new Set(css.toString().match(/\/assets\/[^)"']+\.webp/g)))
        await s.ask(picture)
    }
  }
  const people = []
  await step('First visit of one phone', page)
  await step('The same phone opens the page again', () => s.ask('/', { headers }))
  const host = await s.phone()
  void host
  await step(count + ' guests join', async () => {
    for (let i = 0; i < count; i++) {
      const c = await s.socket((await s.guest('Guest ' + i, '7.7.7.' + i)).cookie)
      c.emit('file', film)
      c.emit('ready', true)
      people.push(c)
    }
  })
  // The host decides the movie from their own phone here.
  const h = await s.connect(host.cookie)
  h.emit('file', film)
  h.emit('ready', true)
  await pause(1)
  const { clock } = await s.pc.room()
  const { body } = await s.pc.post('/command', { action: 'play', partial: true, rev: clock.rev })
  if (!body.ok) throw Error('The movie did not start: ' + body.error)
  await pause(1)
  const watching = await step(count + ' guests watch for ' + seconds + ' s', async () => {
    const timers = people.flatMap((c) => [
      setInterval(() => c.emit('time', () => {}), 8000),
      setInterval(() => c.emit('health', { drift: 0.0123, ahead: 31.2, delay: 42, dropped: 0 }), 15000),
    ])
    await pause(seconds)
    timers.forEach(clearInterval)
  })
  await step('100 chat messages', async () => {
    for (let i = 0; i < 100; i++) {
      people[i % people.length].emit('chat', {
        id: 'message-' + i,
        text: 'About this long is a message.',
      })
      await pause(0.06)
    }
  })
  await step('10 times pause and play', async () => {
    for (let i = 0; i < 20; i++) {
      const { clock } = await s.pc.room()
      await s.pc.post('/command', { action: clock.playing ? 'pause' : 'play', rev: clock.rev })
    }
  })
  console.log('Watching for 3 hours: about', (((watching / seconds) * 10800) / 1e6).toFixed(1), 'MB')
} finally {
  for (const end of ends) await end()
  rmSync('data/test-ngrok-4580.log', { force: true })
}
process.exit(0)
