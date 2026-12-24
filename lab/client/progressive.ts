// Plays the movie from verified chunks while the rest still downloads.
import type { Download } from './download.ts'
import type { Store } from './store.ts'

// Seconds of movie kept ready in front of and behind the current scene.
const AHEAD = 40
const BEHIND = 15
type Source = MediaSource & { streaming?: boolean }
const Managed = (globalThis as any).ManagedMediaSource as (typeof MediaSource & { new (): Source }) | undefined
export const MediaKind = Managed ?? (globalThis.MediaSource as typeof MediaSource | undefined)
export const mediaKind = Managed ? 'ManagedMediaSource' : globalThis.MediaSource ? 'MediaSource' : 'none'

type Lane = { kind: 'video' | 'audio'; buffer: SourceBuffer; from: number; done: boolean; busy: boolean }
export class Unplayable extends Error {}

export class Progressive {
  duration = 0
  private video: HTMLVideoElement
  private store: Store
  private download: Download
  private failed: (e: Error) => void
  private media?: Source
  private url = ''
  private lanes: Lane[] = []
  private turn = 0 // Changes with every jump. Answers to older questions are ignored.
  private closed = false
  private wake?: () => void
  private timer?: number
  constructor(video: HTMLVideoElement, store: Store, download: Download, failed: (e: Error) => void) {
    this.video = video
    this.store = store
    this.download = download
    this.failed = failed
  }
  // Call when a chunk was stored.
  advance = () => {
    this.wake?.()
    this.lanes.forEach((l) => void this.feed(l))
  }
  async open() {
    if (!MediaKind) throw new Unplayable('This browser cannot play during a download.')
    const index = await this.index()
    if (this.closed) return
    const bad = index.tracks.find((t) => !MediaKind!.isTypeSupported(t.mime))
    if (bad)
      throw new Unplayable('This device cannot play the ' + (bad.kind === 'video' ? 'picture' : 'sound') + ' (' + bad.mime + ').')
    this.duration = index.duration
    const media = (this.media = new MediaKind() as Source)
    // Safari opens a managed source only when AirPlay is off.
    this.video.disableRemotePlayback = true
    this.video.src = this.url = URL.createObjectURL(media)
    await new Promise<void>((done, fail) => {
      const timer = setTimeout(() => fail(new Unplayable('The player did not open.')), 8000)
      media.addEventListener('sourceopen', () => (clearTimeout(timer), done()), { once: true })
    })
    if (this.closed) return
    media.duration = index.duration
    // Both must exist before the first append, or the browser refuses the second.
    this.lanes = index.tracks.map((t) => {
      const buffer = media.addSourceBuffer(t.mime)
      return { kind: t.kind, buffer, from: 0, done: false, busy: true }
    })
    for (const lane of this.lanes) {
      const { bytes, shift } = await this.store.ask('start', lane.kind)
      if (this.closed) return
      lane.buffer.timestampOffset = shift
      await this.append(lane, bytes)
      lane.from = await this.store.ask('place', { kind: lane.kind, seconds: this.video.currentTime })
      lane.busy = false
    }
    media.addEventListener('startstreaming', this.advance)
    this.video.addEventListener('seeking', this.jump)
    // Playback uses up the buffer even when nothing new arrives.
    this.timer = window.setInterval(this.advance, 1000)
    await this.plan(false)
    this.advance()
  }
  get buffered() {
    const v = this.video
    for (let i = 0; i < v.buffered.length; i++)
      if (v.buffered.start(i) <= v.currentTime + 0.1 && v.buffered.end(i) > v.currentTime)
        return v.buffered.end(i) - v.currentTime
    return 0
  }
  close() {
    this.closed = true
    this.turn++
    this.wake?.()
    clearInterval(this.timer)
    this.video.removeEventListener('seeking', this.jump)
    this.media?.removeEventListener('startstreaming', this.advance)
    if (this.url && this.video.src === this.url) {
      this.video.removeAttribute('src')
      this.video.load()
    }
    if (this.url) URL.revokeObjectURL(this.url)
  }

  private async index() {
    for (let asked = ''; ; ) {
      const found = await this.store.ask('index')
      if (!('need' in found)) return found
      if (this.closed) throw new Unplayable('Closed')
      const arrived = new Promise<void>((done) => (this.wake = done))
      // Ahead of everything else, because nothing can play without it. Asking again would only
      // restart a chunk that is already on its way.
      if (asked !== (asked = found.need.join())) this.download.prioritize(found.need, true)
      await arrived
    }
  }
  private end(lane: Lane) {
    const { buffered } = lane.buffer,
      now = this.video.currentTime
    // A small gap happens at the very beginning, where the first picture is not exactly at zero.
    for (let i = 0; i < buffered.length; i++)
      if (buffered.start(i) <= now + 0.25 && buffered.end(i) > now) return buffered.end(i)
    return now
  }
  private async feed(lane: Lane) {
    if (lane.busy || lane.done || this.closed || this.media?.streaming === false) return
    if (this.end(lane) - this.video.currentTime > AHEAD) return
    lane.busy = true
    const turn = this.turn
    try {
      const next = await this.store.ask('next', { kind: lane.kind, from: lane.from })
      if (turn !== this.turn) return
      if ('done' in next) {
        lane.done = true
        if (this.lanes.every((l) => l.done && !l.buffer.updating) && this.media!.readyState === 'open')
          this.media!.endOfStream()
        return
      }
      if ('need' in next) return
      await this.trim(lane)
      if (turn !== this.turn) return
      try {
        await this.append(lane, next.bytes)
      } catch (err: any) {
        // The browser's own limit is reached. Playing on makes room, and the timer tries again.
        if (err?.name === 'QuotaExceededError') return
        throw err
      }
      if (turn === this.turn) lane.from = next.to
    } catch (err) {
      if (turn === this.turn && !this.closed) this.failed(err as Error)
      return
    } finally {
      lane.busy = false
      // The jump could not touch this lane while it was busy.
      if (turn !== this.turn && !this.closed) void this.restart(lane)
    }
    if (++this.pieces % 5 === 0) void this.plan(false)
    void this.feed(lane)
  }
  private pieces = 0
  private async plan(jump: boolean) {
    const turn = this.turn,
      from = Object.fromEntries(this.lanes.filter((l) => !l.done).map((l) => [l.kind, l.from]))
    const chunks = await this.store.ask('ahead', { from, seconds: AHEAD })
    if (turn === this.turn && !this.closed) this.download.prioritize(chunks, jump)
  }
  private jump = () => {
    const now = this.video.currentTime,
      inside = (l: Lane) => {
        for (let i = 0; i < l.buffer.buffered.length; i++)
          if (l.buffer.buffered.start(i) <= now + 0.25 && l.buffer.buffered.end(i) > now + 0.25) return true
        return false
      }
    if (this.lanes.every(inside)) return
    this.turn++
    for (const lane of this.lanes) if (!lane.busy) void this.restart(lane)
  }
  // Empties one lane and continues from the scene that is wanted now.
  private async restart(lane: Lane) {
    lane.busy = true
    let turn
    try {
      do {
        turn = this.turn
        if (lane.buffer.buffered.length) await this.update(lane, () => lane.buffer.remove(0, Infinity))
        lane.done = false
        lane.from = await this.store.ask('place', { kind: lane.kind, seconds: this.video.currentTime })
      } while (turn !== this.turn && !this.closed)
    } catch (err) {
      if (!this.closed) this.failed(err as Error)
      return
    } finally {
      lane.busy = false
    }
    if (this.closed) return
    // The last lane to finish knows every new position.
    if (this.lanes.every((l) => !l.busy)) {
      await this.plan(true).catch(this.failed)
      this.advance()
    }
  }
  private async trim(lane: Lane) {
    const { buffered } = lane.buffer,
      until = this.video.currentTime - BEHIND
    if (buffered.length && buffered.start(0) < until - 10)
      await this.update(lane, () => lane.buffer.remove(0, until))
  }
  private append = (lane: Lane, bytes: Uint8Array) =>
    this.update(lane, () => lane.buffer.appendBuffer(bytes as Uint8Array<ArrayBuffer>))
  private update(lane: Lane, run: () => void) {
    return new Promise<void>((done, fail) => {
      const { buffer } = lane
      const finish = (e: Event) => {
        buffer.removeEventListener('updateend', finish)
        buffer.removeEventListener('error', finish)
        if (e.type === 'error') fail(new Unplayable('The player refused a part of the movie.'))
        else done()
      }
      buffer.addEventListener('updateend', finish)
      buffer.addEventListener('error', finish)
      try {
        run()
      } catch (err) {
        buffer.removeEventListener('updateend', finish)
        buffer.removeEventListener('error', finish)
        fail(err)
      }
    })
  }
}
