// Fetches the movie over a direct connection, most urgent chunks first.
import type { Note } from '../../shared/wire'
import { introduce, Refused } from './introduce'
import { CHUNK } from './saved'
import type { Store } from './store'

// Asked for but not yet stored. This is also the most memory a transfer can use here.
const WINDOW = 8
const PATIENCE = 25000
export type Ending =
  // The connection was there and went away.
  | 'lost'
  // No direct way between the two devices was found.
  | 'unreachable'
  // The host does not send this movie, or no longer does.
  | 'off'
  // Somebody else took the place first.
  | 'wait'
  // The room itself did not answer.
  | 'offline'

export class Transfer {
  // Identifies the complete file. The PC needs a while to calculate it.
  digest = ''
  count = 0
  private pc?: RTCPeerConnection
  private channel?: RTCDataChannel
  private running = false
  private asked = new Set<number>()
  private urgent: number[] = []
  private cursor = 0
  private recent: { at: number; count: number }[] = []
  constructor(
    private store: Store,
    private have: Uint8Array,
    private size: number,
    private on: { stored(): void; ended(why: Ending): void; digest(): void },
  ) {
    for (const one of have) this.count += one
  }
  get complete() {
    return this.count === this.have.length
  }
  get connected() {
    return this.running
  }
  get stored() {
    return Math.min(this.count * CHUNK, this.size)
  }
  // Bytes per second over the last seconds.
  get speed() {
    const now = performance.now()
    this.recent = this.recent.filter((r) => now - r.at < 6000)
    const [first] = this.recent
    return first && now - first.at > 500
      ? ((this.count - first.count) * CHUNK) / ((now - first.at) / 1000)
      : 0
  }
  heard(event: 'stored' | 'bad', index: number) {
    this.asked.delete(index)
    if (event === 'stored' && !this.have[index]) {
      this.recent.push({ at: performance.now(), count: this.count })
      this.have[index] = 1
      this.count++
      this.on.stored()
    }
    // A damaged chunk is simply still missing, so it is asked for again.
    this.fill()
  }
  // The stored copy of these turned out to be damaged.
  drop(chunks: number[]) {
    for (const i of chunks) {
      this.count -= this.have[i]
      this.have[i] = 0
    }
    this.cursor = 0
    this.fill()
  }
  // Also used to go on after a lost connection. Stored chunks are kept.
  async open() {
    this.close()
    const pc = (this.pc = new RTCPeerConnection({ iceServers: [] })),
      channel = (this.channel = pc.createDataChannel('movie'))
    channel.binaryType = 'arraybuffer'
    const end = (why: Ending) => {
      if (this.pc !== pc) return
      this.close()
      this.on.ended(why)
    }
    const timer = setTimeout(() => this.pc === pc && !this.running && end('unreachable'), PATIENCE)
    channel.onmessage = ({ data }) => {
      if (this.pc !== pc) return
      if (typeof data !== 'string') return this.store.receive(data)
      const note = JSON.parse(data) as Note
      if (note.t === 'digest') {
        this.digest = note.sha256
        this.on.digest()
      } else if (note.t === 'error' || note.size !== this.size || note.chunk !== CHUNK) end('off')
      else {
        this.running = true
        this.fill()
      }
    }
    const gone = () => end(this.running ? 'lost' : 'unreachable')
    channel.onclose = gone
    // The channel itself can stay open for ever when the network simply disappears.
    pc.onconnectionstatechange = () => pc.connectionState === 'failed' && gone()
    try {
      await introduce(pc, 'movie/connect')
    } catch (err) {
      const code = err instanceof Refused ? err.code : ''
      end(code === 'off' || code === 'out' ? 'off' : /wait|busy/.test(code) ? 'wait' : 'offline')
    }
    // Ended already, so there is nothing left to wait for.
    if (this.pc !== pc) clearTimeout(timer)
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
    const { pc } = this
    this.pc = this.channel = undefined
    this.running = false
    this.asked.clear()
    this.recent = []
    pc?.close()
  }
  private fill(type: 'want' | 'reset' = 'want') {
    if (!this.running || this.channel?.readyState !== 'open') return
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
}
