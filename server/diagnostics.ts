import { arch, cpus, freemem, release, totalmem } from 'node:os'

// Every word that can appear in the list of events. Nothing else is ever recorded, so a name, a
// link, a file or a message cannot slip in.
export type Happening =
  | 'room opened'
  | 'room ended'
  | 'ngrok dropped'
  | 'ngrok back'
  | 'ngrok failed'
  | 'device connected'
  | 'device disconnected'
  | 'helper stopped'
  | 'movie file unavailable'
  | 'sending stopped by a problem'
  | 'pc was asleep'
  | 'visitor slowed down'
  | 'saving failed'
  | 'saving works again'
const KEPT = 200

// What the host can look at, and send to somebody who helps. It stays in memory on this PC.
export class Diagnostics {
  private events: { at: number; what: Happening; times: number }[] = []
  private since = Date.now()
  private cpu = { used: process.cpuUsage(), at: performance.now() }
  note(what: Happening, now = Date.now()) {
    const last = this.events.at(-1)
    if (last?.what === what && now - last.at < 60000) last.times++
    else this.events.push({ at: now, what, times: 1 })
    if (this.events.length > KEPT) this.events.shift()
  }
  machine() {
    const now = performance.now(),
      used = process.cpuUsage(this.cpu.used),
      percent = (used.user + used.system) / 10 / Math.max(1, now - this.cpu.at),
      { rss, heapUsed } = process.memoryUsage()
    this.cpu = { used: process.cpuUsage(), at: now }
    const mb = (n: number) => Math.round(n / 1048576)
    return {
      ...{ system: process.platform + ' ' + release() + ' ' + arch(), node: process.version },
      ...{ cores: cpus().length, memoryMB: mb(totalmem()), freeMB: mb(freemem()) },
      ...{ serverMB: mb(rss), heapMB: mb(heapUsed), processorPercent: Math.round(percent * 10) / 10 },
      runningMinutes: Math.round((Date.now() - this.since) / 60000),
    }
  }
  list() {
    return this.events.map(({ at, what, times }) => ({
      ...{ time: new Date(at).toISOString(), what },
      ...(times > 1 ? { times } : {}),
    }))
  }
}

// How well one device follows the movie. Only plain numbers within limits are accepted.
export type Health = { drift: number; ahead: number; delay: number; dropped: number }
export function healthOf(value: any): Health | null {
  if (!value || typeof value !== 'object') return null
  const number = (name: string, limit: number) => {
    const n = value[name]
    return Number.isFinite(n) ? Math.round(Math.max(-limit, Math.min(limit, n)) * 100) / 100 : 0
  }
  return {
    drift: number('drift', 60),
    ahead: number('ahead', 86400),
    delay: number('delay', 60000),
    dropped: number('dropped', 1e6),
  }
}
