// Stands in for cloudflared, so rehearsals never open a public address.
import { appendFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

if (process.env.FAKE_TUNNEL === 'refuse') {
  console.error('ERR failed to request quick tunnel from https://api.trycloudflare.com/tunnel')
  process.exit(1)
}
writeFileSync(process.env.FAKE_TUNNEL_PID, String(process.pid))
appendFileSync(process.env.FAKE_TUNNEL_PID + '.log', process.argv.slice(2).join(' ') + '\n')
// Also stands in for the public address book. A dead address is never listed,
// and "first" means only the first kind of connection has that problem.
const mode = process.env.FAKE_TUNNEL
const dead = mode === 'dead' || (mode === 'first' && !process.argv.includes('http2'))
const born = Date.now()
createServer((req, res) => {
  if (mode === 'blocked') return res.destroy()
  const listed =
    !dead && Date.now() - born > (mode === 'slow' ? 5000 : 1200) && req.url.endsWith('type=A')
  res.end(JSON.stringify(listed ? { Answer: [{ type: 1, data: '127.0.0.1' }] } : { Status: 3 }))
}).listen(Number(process.env.FAKE_DNS_PORT), '127.0.0.1')
console.error('INF |  https://movie-night-test.trycloudflare.com  |')
setTimeout(() => console.error('INF Registered tunnel connection connIndex=0'), 700)
setInterval(() => {}, 1000)
