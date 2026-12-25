import type { Film } from '../../shared/room'
import type { Source } from '../source'
import { kindOf } from './container'
import { myTurn, Refused } from './introduce'
import { canStream, Progressive, type Facts } from './progressive'
import { erase, MOVIE_NAME } from './saved'
import { Store } from './store'
import { Transfer, type Ending } from './transfer'

export type Phase =
  | 'opening'
  | 'queued'
  | 'connecting'
  | 'preparing'
  | 'downloading'
  | 'checking'
  | 'complete'
  | 'paused'
  | 'lost'
  | 'unreachable'
  | 'stopped'
  | 'failed'
export type Getting = {
  phase: Phase
  // The place in the queue, starting with one.
  place: number
  stored: number
  size: number
  speed: number
  problem: string
  // Seconds of the movie, for judging whether the download is fast enough.
  duration: number
  // This browser could play the movie before all of it is here.
  early: boolean
}
type Hooks = {
  changed(now: Getting): void
  // Answers whether this browser could open it.
  play(source: Source): Promise<boolean>
  // The same movie from another place, without starting over.
  swap(source: Source): Promise<void>
  // The movie may not be played any longer.
  stop(): void
}
const RETRY = 3000
const canPlay = (facts: Facts) => {
  const v = document.createElement('video')
  return facts.tracks.every((t) => v.canPlayType(t.mime))
}
function explain(err: any) {
  if (err?.name === 'QuotaExceededError')
    return 'There is not enough free space for the movie. Free some up, or use your own copy of the file.'
  if (err?.name === 'NoModificationAllowedError')
    return 'Another tab is already downloading a movie. Close it, then try again.'
  if (err?.problem === 'fragmented' || err?.problem === 'unsupported')
    return 'This kind of file cannot be played here. Ask the host for an ordinary MP4.'
  if (err?.problem) return 'The movie file on the PC seems to be damaged.'
  if (err instanceof Unplayable) return err.message
  return 'This browser could not store the movie. A private window often cannot. Try a normal one.'
}
class Unplayable extends Error {}
const visible = () =>
  new Promise<void>((done) => {
    if (!document.hidden) return done()
    const look = () => {
      if (document.hidden) return
      document.removeEventListener('visibilitychange', look)
      done()
    }
    document.addEventListener('visibilitychange', look)
  })

// One movie on its way from the PC to this device. Once every byte was checked, it is an ordinary
// file and opens by itself. Whoever does not want to wait can watch while the rest arrives.
export class Download {
  now: Getting
  private store?: Store
  private transfer?: Transfer
  private stream?: Progressive
  private whole = ''
  private ending = '.mp4'
  private timer = 0
  private closed = false
  private swapping = false
  private reached = false
  private misses = 0
  private verifying = false
  private facts?: Facts
  private wake?: () => void
  constructor(
    private film: Film,
    private video: HTMLVideoElement,
    private on: Hooks,
  ) {
    this.now = {
      ...{ phase: 'opening', place: 0, stored: 0, size: film.bytes },
      ...{ speed: 0, problem: '', duration: film.duration, early: false },
    }
  }
  // Every page keeps showing the newest numbers, also while nothing arrives.
  private set(phase: Phase, more: Partial<Getting> = {}) {
    const { transfer } = this
    this.now = {
      ...this.now,
      ...{ stored: transfer?.stored ?? this.now.stored, speed: transfer?.speed ?? 0 },
      ...{ phase, ...more },
    }
    this.on.changed(this.now)
  }
  refresh() {
    if (this.now.phase === 'downloading' || this.now.phase === 'preparing') this.set(this.now.phase)
  }
  async start() {
    this.set('opening', { problem: '' })
    const store = (this.store = new Store())
    store.onEvent = (e) => {
      if (this.closed) return
      if (e.event === 'broken') return this.fail(e)
      this.transfer?.heard(e.event, e.index)
    }
    try {
      const { have, verified } = await store.ask('open', this.film)
      if (this.closed) return
      const transfer = (this.transfer = new Transfer(store, have, this.film.bytes, {
        stored: () => {
          this.reached = true
          this.misses = 0
          this.wake?.()
          this.stream?.advance()
          this.moving()
        },
        ended: this.ended,
        digest: () => void this.verify(),
      }))
      if (verified && transfer.complete) return await this.finish()
      void this.connect()
      const facts = await this.index()
      if (this.closed) return
      if (!canPlay(facts))
        throw new Unplayable(
          'This device cannot play the movie. It should be an MP4 with H.264 video and AAC sound.',
        )
      this.facts = facts
      this.now.early = canStream(facts)
      this.moving()
    } catch (err) {
      if (!this.closed) this.fail(err)
    }
  }
  // Does not wait for the rest. Every scene has to arrive before it is needed.
  watchNow() {
    const { facts, store, transfer } = this
    if (this.closed || this.stream || this.whole || !facts || !store || !transfer) return
    if (!this.now.early || this.verifying || transfer.complete) return
    const stream = (this.stream = new Progressive(this.video, store, transfer, facts, (err) =>
      this.fail(err),
    ))
    void this.on.play(this.source(stream.url, () => stream.close()))
    this.set(this.now.phase)
  }
  private source(url: string, release = () => {}): Source {
    const { bytes, sample, duration } = this.film
    return {
      url,
      label: '',
      stream: !!this.stream,
      identify: async () => ({ bytes, sample, duration }),
      release: () => {
        release()
        // Another file took over, so this download has no purpose any more.
        if (!this.swapping) void this.close()
      },
    }
  }
  private async index(): Promise<Facts> {
    for (let asked = ''; ;) {
      const found = await this.store!.ask('index')
      if (!('need' in found) || this.closed) return found as Facts
      const arrived = new Promise<void>((done) => (this.wake = done))
      // Ahead of everything else, because nothing can play without it. Asking again would only
      // restart a chunk that is already on its way.
      if (asked !== (asked = found.need.join())) this.transfer!.prioritize(found.need, true)
      await arrived
    }
  }
  private connect = async () => {
    clearTimeout(this.timer)
    const { phase } = this.now
    if (this.closed || phase === 'paused') return
    try {
      const place = await myTurn()
      if (this.closed || this.now.phase === 'paused') return
      if (place) {
        this.set('queued', { place })
        return this.later()
      }
      this.set('connecting')
      await this.transfer!.open()
    } catch (err) {
      if (!this.closed)
        this.ended(err instanceof Refused && /off|out/.test(err.code) ? 'off' : 'offline')
    }
  }
  private later() {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(this.connect, RETRY)
  }
  private ended = (why: Ending) => {
    // Everything is here already, so the PC is no longer needed.
    if (this.closed || this.now.phase === 'paused' || this.verifying) return
    if (this.now.phase === 'complete') return
    if (why === 'off') return this.revoke()
    // A first attempt that fails will fail again. Later it is more likely a short interruption.
    if (why === 'unreachable' && (!this.reached || ++this.misses > 3)) return this.set('unreachable')
    this.set(why === 'wait' ? 'queued' : 'lost', { place: 1 })
    this.later()
  }
  private revoke() {
    this.set('stopped')
    // An unfinished copy ends with the permission. A finished one stays with its owner.
    if (this.stream) this.on.stop()
    void this.close()
  }
  private moving() {
    const { transfer } = this
    if (!transfer || this.now.phase === 'paused' || !(transfer.connected || transfer.complete)) return
    if (transfer.complete) void this.verify()
    else this.set(this.facts ? 'downloading' : 'preparing')
  }
  private async verify() {
    const { store, transfer } = this
    if (this.verifying || !store || !transfer?.complete) return
    this.set('checking')
    if (!transfer.digest) return
    this.verifying = true
    try {
      for (let from: number | null = 0; from !== null;) {
        const { bad, next }: { bad: number[]; next: number | null } = await store.ask('check', from)
        if (this.closed) return
        if (bad.length) {
          this.verifying = false
          transfer.drop(bad)
          return this.moving()
        }
        from = next
      }
      if ((await store.ask('digest')) !== transfer.digest) {
        await store.ask('remove')
        throw new Unplayable('The movie arrived damaged. Start the download again.')
      }
      await store.ask('seal')
      transfer.close()
      await this.finish()
    } catch (err) {
      if (!this.closed) this.fail(err)
    }
  }
  private async finish() {
    // While it plays, nothing changes under the movie. Saving a copy does that later.
    if (this.stream) return this.set('complete', { speed: 0 })
    const url = await this.file()
    if (this.closed) return URL.revokeObjectURL(url)
    this.set('complete', { speed: 0 })
    // The copy stays available when this browser cannot open it from its own storage.
    this.swapping = true
    let opened = false
    // A locked phone opens nothing, which says nothing about the movie.
    for (let locked = true; !opened && locked && !this.closed;) {
      await visible()
      locked = false
      const notice = () => (locked ||= document.hidden)
      document.addEventListener('visibilitychange', notice)
      if (!this.closed) opened = await this.on.play(this.source(url))
      document.removeEventListener('visibilitychange', notice)
    }
    this.swapping = false
    if (!opened && !this.closed)
      this.set('complete', {
        problem:
          'The movie is here, but this browser could not open it by itself. Tap Save a copy, then Choose local file, and pick the saved movie.',
      })
  }
  // Joins the stored parts into one file without copying them.
  private async file() {
    this.stream?.close()
    const parts = await this.store!.ask('release'),
      folder = await navigator.storage.getDirectory(),
      stored = await (await folder.getFileHandle(MOVIE_NAME)).getFile()
    const slices = parts.map((p) => stored.slice(p.from, p.to)),
      kind = kindOf(new Uint8Array(await slices[0].slice(0, 64).arrayBuffer()))
    this.ending = kind.ending
    this.whole = URL.createObjectURL(new Blob(slices, { type: kind.type }))
    return this.whole
  }
  async save(name: string) {
    if (!this.whole) {
      this.swapping = true
      try {
        const url = await this.file()
        this.stream = undefined
        await this.on.swap(this.source(url))
      } finally {
        this.swapping = false
      }
    }
    const link = document.createElement('a')
    link.href = this.whole
    link.download = (name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim() || 'Movie') + this.ending
    link.click()
  }
  pause() {
    clearTimeout(this.timer)
    this.transfer?.close()
    this.set('paused')
  }
  resume() {
    this.misses = 0
    this.set('connecting')
    void this.connect()
  }
  private fail(err: unknown) {
    if (this.closed) return
    this.set('failed', { problem: explain(err) })
    if (this.stream) this.on.stop()
    void this.close()
  }
  // What is stored stays, so the same movie can go on later.
  async close(forget = false) {
    if (this.closed && !forget) return
    this.closed = true
    clearTimeout(this.timer)
    this.wake?.()
    this.transfer?.close()
    this.stream?.close()
    if (this.whole) URL.revokeObjectURL(this.whole)
    const { store } = this
    this.store = undefined
    if (store) {
      await store.ask(forget ? 'remove' : 'close').catch(() => {})
      store.stop()
    } else if (forget) await erase().catch(() => {})
  }
}
