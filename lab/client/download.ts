// Fetches the movie over a direct connection, most urgent chunks first.
import { connect, routeOf } from './api.ts'
import type { Note } from '../shared/wire.ts'
import type { Store } from './store.ts'

// Asked for but not yet stored. This is also the most memory a transfer can use here.
const WINDOW = 8
const PATIENCE = 25000
export type DownloadState = 'connecting' | 'connected' | 'lost' | 'unreachable' | 'stopped' | 'broken'
export type Progress = { stored: number; total: number; size: number; speed: number }

export class Download {
  route?: Awaited<ReturnType<typeof routeOf>>
  setupMs = 0
  digest = ''
  state: DownloadState = 'connecting'
  problem?: { name: string }
  private pc?: RTCPeerConnection
  private channel?: RTCDataChannel
  private have = new Uint8Array(0)
  private count = 0
  private size = 0
  private chunk = 0
  private asked = new Set<number>()
  private urgent: number[] = []
  private cursor = 0
  private recent: { at: number; count: number }[] = []
  private store: Store
  private changed: () => void
  private stored: () => void
  constructor(store: Store, changed: () => void, stored: () => void) {
    this.store = store
    this.changed = changed
    this.stored = stored
    store.onEvent = (e) => {
      if (e.event === 'broken') {
        this.problem ??= e
        return this.end('broken')
      }
      this.asked.delete(e.index)
      if (e.event === 'stored' && !this.have[e.index]) {
        this.have[e.index] = 1
        this.count++
        const now = performance.now()
        this.recent = [...this.recent.filter((r) => now - r.at < 4000), { at: now, count: this.count }]
        this.stored()
        this.changed()
      }
      // A damaged chunk is simply still missing, so it is asked for again.
      this.fill()
    }
  }
  get complete() {
    return this.count > 0 && this.count === this.have.length
  }
  get progress(): Progress {
    const [first] = this.recent,
      last = this.recent.at(-1)
    const seconds = first && last ? (last.at - first.at) / 1000 : 0
    return {
      stored: Math.min(this.count * this.chunk, this.size),
      total: this.have.length,
      size: this.size,
      speed: seconds ? ((last!.count - first.count) * this.chunk) / seconds : 0,
    }
  }
  // Also used to continue after a lost connection. Stored chunks are kept.
  async open(): Promise<void> {
    this.drop()
    this.setState('connecting')
    const from = performance.now(),
      pc = (this.pc = new RTCPeerConnection({ iceServers: [] })),
      channel = (this.channel = pc.createDataChannel('movie'))
    channel.binaryType = 'arraybuffer'
    const current = () => this.pc === pc
    const ready = new Promise<boolean>((done) => {
      const timer = setTimeout(() => done(false), PATIENCE)
      const finish = (ok: boolean) => {
        clearTimeout(timer)
        done(ok)
      }
      channel.onmessage = async ({ data }) => {
        if (!current()) return
        if (typeof data !== 'string') return this.store.receive(data)
        const note = JSON.parse(data) as Note
        if (note.t === 'digest') {
          this.digest = note.sha256
          this.changed()
        } else if (note.t === 'error') this.end('stopped')
        else {
          try {
            if (!this.have.length) {
              await this.store.ask('open', note)
              this.have = new Uint8Array(Math.ceil(note.size / note.chunk))
              this.size = note.size
              this.chunk = note.chunk
            }
            finish(note.size === this.size)
          } catch (err) {
            this.problem ??= err as Error
            if (current()) this.end('broken')
            finish(false)
          }
        }
      }
      channel.onclose = () => {
        if (current() && this.state === 'connected') this.setState('lost')
        finish(false)
      }
      pc.onconnectionstatechange = () => {
        if (pc.connectionState !== 'failed') return
        // The channel itself can stay open for ever when the network simply disappears.
        if (current() && this.state === 'connected') this.setState('lost')
        finish(false)
      }
    })
    try {
      await connect(pc, 'movie')
    } catch {
      if (current()) this.end('unreachable')
      return
    }
    const ok = await ready
    if (!current() || this.state !== 'connecting') return
    if (!ok) return this.end('unreachable')
    this.setupMs = Math.round(performance.now() - from)
    this.route = await routeOf(pc)
    if (!current()) return
    this.setState('connected')
    this.fill()
  }
  // Chunks the player needs soon. A jump also drops what is already on its way.
  prioritize(chunks: number[], jump: boolean) {
    this.urgent = chunks
    if (jump) {
      this.asked.clear()
      this.fill('reset')
    } else this.fill()
  }
  // Silent, because whoever closes it already knows. Only outside events are reported.
  close() {
    this.drop()
    this.state = 'stopped'
  }
  private fill(type: 'want' | 'reset' = 'want') {
    if (this.channel?.readyState !== 'open' || this.state !== 'connected') return
    const chunks: number[] = [],
      room = WINDOW - this.asked.size
    const add = (i: number) => {
      if (chunks.length < room && !this.have[i] && !this.asked.has(i)) {
        this.asked.add(i)
        chunks.push(i)
      }
    }
    this.urgent = this.urgent.filter((i) => !this.have[i])
    this.urgent.forEach(add)
    while (this.have[this.cursor]) this.cursor++
    for (let i = this.cursor; i < this.have.length && chunks.length < room; i++) add(i)
    if (chunks.length || type === 'reset') this.channel.send(JSON.stringify({ t: type, chunks }))
  }
  private setState(state: DownloadState) {
    this.state = state
    this.changed()
  }
  private end(state: DownloadState) {
    this.drop()
    this.setState(state)
  }
  private drop() {
    const pc = this.pc
    this.pc = undefined
    this.channel = undefined
    this.asked.clear()
    this.recent = []
    pc?.close()
  }
}
