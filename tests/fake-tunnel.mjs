// Stands in for cloudflared, so rehearsals never open a public address.
import { writeFileSync } from 'node:fs'

if (process.env.FAKE_TUNNEL === 'refuse') {
  console.error('ERR failed to request quick tunnel from https://api.trycloudflare.com/tunnel')
  process.exit(1)
}
writeFileSync(process.env.FAKE_TUNNEL_PID, String(process.pid))
console.error('INF |  https://movie-night-test.trycloudflare.com  |')
setTimeout(() => console.error('INF Registered tunnel connection connIndex=0'), 700)
setInterval(() => {}, 1000)
