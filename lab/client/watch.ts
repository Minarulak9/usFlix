// One download-and-watch attempt, from the first connection to the checked file.
import { Download, type Progress } from './download.ts'
import { Progressive } from './progressive.ts'
import { Store } from './store.ts'
import { FILE_NAME } from './names.ts'
import { say } from './ui.tsx'

type Phase = 'idle' | 'connecting' | 'preparing' | 'playing' | 'verifying' | 'complete' | 'lost' | 'unreachable' | 'failed'
export type WatchFacts = {
  setupMs: number
  route?: unknown
  firstFrameMs?: number
  bytesAtFirstFrame?: number
  aheadMs?: number
  backMs?: number
  completeMs?: number
  playedBeforeComplete?: boolean
  identical?: boolean
  reconnects: number
  stalls: number
}
const none: Progress = { stored: 0, total: 0, size: 0, speed: 0 }
export class Watch {
  phase: Phase = 'idle'
  problem = ''
  facts: WatchFacts = { setupMs: 0, reconnects: 0, stalls: 0 }
  private video: () => HTMLVideoElement
  private changed: () => void
  private store?: Store
  private download?: Download
  private player?: Progressive
  private began = 0
  private saved = ''
  constructor(video: () => HTMLVideoElement, changed: () => void) {
    this.video = video
    this.changed = changed
  }
  get progress() {
    return this.download?.progress ?? none
  }
  report = () => ({ ...this.facts, problem: this.problem || undefined, phase: this.phase, ...this.progress })

  async start() {
    const v = this.video()
    // iPhone allows sound only when play() runs directly inside the tap, before any waiting.
    v.play().catch(() => {})
    v.removeAttribute('src')
    v.load()
    await this.stop()
    this.facts = { setupMs: 0, reconnects: 0, stalls: 0 }
    this.began = performance.now()
    this.set('connecting')
    const store = (this.store = new Store()),
      mine = () => this.store === store
    const download = (this.download = new Download(
      store,
      () => {
        if (!mine()) return
        if (download.state === 'lost' && this.phase !== 'complete') this.set('lost')
        else if (download.state === 'unreachable') this.set('unreachable')
        else if (download.state === 'broken') this.fail(
            download.problem?.name === 'QuotaExceededError'
              ? download.problem
              : Error('This browser could not store the movie. A private window often cannot. Try a normal one.'),
          )
        else if (download.state === 'stopped') this.fail(Error('The PC stopped sharing this movie.'))
        else if (download.complete && download.digest && (this.phase === 'preparing' || this.phase === 'playing'))
          void this.check(store, download).catch((err) => mine() && this.fail(err))
        this.changed()
      },
      () => this.player?.advance(),
    ))
    await download.open()
    if (!mine() || download.state !== 'connected') return
    this.facts.setupMs = download.setupMs
    this.facts.route = download.route
    this.set('preparing')
    this.firstFrame(v, () => {
      if (!mine()) return
      this.facts.firstFrameMs = Math.round(performance.now() - this.began)
      this.facts.bytesAtFirstFrame = this.progress.stored
      this.facts.playedBeforeComplete = !download.complete
      if (this.phase === 'preparing') this.set('playing')
      this.changed()
    })
    v.addEventListener('waiting', this.stalled)
    const player = (this.player = new Progressive(v, store, download, (err) => mine() && this.fail(err)))
    try {
      await player.open()
      await v.play().catch((err) => {
        // Autoplay was refused. The movie waits for the Play button.
        if (err?.name !== 'NotAllowedError' && err?.name !== 'AbortError') throw err
      })
    } catch (err) {
      if (mine() && this.phase !== 'unreachable') this.fail(err)
    }
  }
  async resume() {
    this.facts.reconnects++
    this.set(this.facts.firstFrameMs === undefined ? 'preparing' : 'playing')
    await this.download?.open()
  }
  // Measures until the new scene really moves.
  async jump(where: 'ahead' | 'back') {
    const v = this.video(),
      from = performance.now(),
      target = v.duration * (where === 'ahead' ? 0.8 : 0.1)
    v.currentTime = target
    await v.play().catch(() => {})
    await new Promise<void>((done, fail) => {
      const end = setInterval(() => {
        const late = performance.now() - from > 30000
        if (!late && (v.seeking || v.currentTime < target + 0.15)) return
        clearInterval(end)
        if (late) fail(Error('The new scene did not start within 30 seconds.'))
        else done()
      }, 50)
    })
    this.facts[where === 'ahead' ? 'aheadMs' : 'backMs'] = Math.round(performance.now() - from)
    this.changed()
  }
  async stop() {
    const { store, download, player } = this
    this.store = undefined
    this.download = undefined
    this.player = undefined
    player?.close()
    download?.close()
    const v = this.video()
    v.removeEventListener('waiting', this.stalled)
    if (this.saved) {
      if (v.src === this.saved) v.removeAttribute('src')
      URL.revokeObjectURL(this.saved)
      this.saved = ''
    }
    this.problem = ''
    this.set('idle')
    await store?.ask('remove').catch(() => {})
    store?.stop()
  }
  async save() {
    const link = document.createElement('a')
    link.href = this.saved
    link.download = 'UsFlix test movie.mp4'
    link.click()
  }

  private async check(store: Store, download: Download) {
    this.set('verifying')
    this.facts.completeMs = Math.round(performance.now() - this.began)
    this.facts.identical = (await store.ask('verify')) === download.digest
    if (this.store !== store) return
    if (!this.facts.identical) throw Error('The stored movie differs from the original.')
    download.close()
    // The player keeps the same picture, now from the finished file, at the same moment.
    const parts = await store.ask('release')
    const file = await (await (await navigator.storage.getDirectory()).getFileHandle(FILE_NAME)).getFile()
    if (this.store !== store) return
    const v = this.video(),
      at = v.currentTime,
      paused = v.paused
    this.player?.close()
    this.player = undefined
    // Refers to the stored parts without copying them.
    const whole = new Blob(
      parts.map((p) => file.slice(p.from, p.to)),
      { type: 'video/mp4' },
    )
    this.saved = URL.createObjectURL(whole)
    v.src = this.saved
    v.currentTime = at
    if (!paused) await v.play().catch(() => {})
    this.set('complete')
  }
  private stalled = () => {
    if (this.phase === 'playing') this.facts.stalls++
  }
  private firstFrame(v: HTMLVideoElement, seen: () => void) {
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(seen)
    else v.addEventListener('playing', seen, { once: true })
  }
  private fail(err: unknown) {
    // Closing things below causes more errors. Only the first one explains what happened.
    if (this.phase === 'failed') return
    this.phase = 'failed'
    this.problem = say(err)
    this.player?.close()
    this.player = undefined
    this.download?.close()
    this.set('failed')
  }
  private set(phase: Phase) {
    this.phase = phase
    this.changed()
  }
}
