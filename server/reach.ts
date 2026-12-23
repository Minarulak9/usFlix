import { request as plain } from 'node:http'
import { request as secure } from 'node:https'

// Asks public resolvers over HTTPS. This PC's own lookup would remember a "not found"
// answer, and says nothing about what a phone on another network will see.
const resolvers = process.env.USFLIX_RESOLVER
  ? [process.env.USFLIX_RESOLVER]
  : ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve']
export type Reach = 'works' | 'dead' | 'unknown'

async function lookup(resolver: string, host: string) {
  const ask = async (type: 'A' | 'AAAA', code: number) => {
    const r = await fetch(resolver + '?name=' + host + '&type=' + type, {
      headers: { accept: 'application/dns-json' },
      signal: AbortSignal.timeout(5000),
    })
    if (!r.ok) throw Error()
    const { Answer = [] } = (await r.json()) as { Answer?: { type: number; data: string }[] }
    return Answer.filter((a) => a.type === code).map((a) => a.data)
  }
  return (await Promise.all([ask('A', 1), ask('AAAA', 28)])).map((all) => all[0]).filter(Boolean)
}
// Goes out to Cloudflare and back in through the tunnel, as a phone would.
function visit(host: string, ip: string, proof: string) {
  const edge = process.env.USFLIX_EDGE
  return new Promise<boolean>((done) => {
    const options = { path: '/api/up', headers: { host }, agent: false, timeout: 6000 }
    const req = edge
      ? plain({ ...options, host: '127.0.0.1', port: Number(edge) })
      : secure({ ...options, host: ip, servername: host })
    req.on('response', (res) => {
      let text = ''
      res.on('data', (part) => {
        text += part
        if (text.length > 200) req.destroy()
      })
      res.on('end', () => done(res.statusCode === 200 && text === proof))
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => done(false))
    req.on('close', () => done(false))
    req.end()
  })
}
export async function reach(host: string, proof: string): Promise<Reach> {
  const answers = await Promise.all(resolvers.map((r) => lookup(r, host).catch(() => null)))
  // Some networks block these resolvers. That is not evidence against the address.
  if (answers.every((a) => a === null)) return 'unknown'
  const ips = [...new Set(answers.flatMap((a) => a ?? []))]
  const visits = await Promise.all(ips.map((ip) => visit(host, ip, proof)))
  return visits.includes(true) ? 'works' : 'dead'
}
