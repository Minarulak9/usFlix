import { io } from 'socket.io-client'
import {
  fits,
  mayControl,
  position,
  PROTOCOL,
  type Closing,
  type Command,
  type Movie,
  type Note,
  type Outcome,
  type Seat,
  type State,
} from '../shared/room'
import { CatchUp, START } from '../shared/catchup'
import { metadata, pcMovie, type Source } from './source'

export type Preview = 'off' | 'starting' | 'playing' | 'checked'
export type Listener = {
  state(s: State): void
  notify(text: string): void
  online(on: boolean): void
  notes(list: Note[]): void
  latency(ms: number): void
  preview(value: Preview): void
  // This device stopped by itself and is not following the group.
  held(on: boolean): void
  // Another movie file is in the player, or none.
  source(source: Source | undefined, loading: boolean): void
}
const UNPLAYABLE =
  'Could not play this file. Check that it finished downloading. It should be an MP4 with H.264 video and AAC sound, opened in Safari or Chrome.'
const touch = () => matchMedia('(pointer: coarse)').matches

export class Player {
  socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true })
  state?: State
  movie?: Movie
  source?: Source
  unlocked = false
  offset = 0
  connected = false
  held = false
  // The place is gone for good. Only an invitation brings this device back.
  over = false
  // The sound check found no sound or no picture in this file.
  unplayable = false
  private samples: { rtt: number; offset: number }[] = []
  private timers: number[] = []
  private start?: number
  private dropping?: number
  // Safari, where every change of the speed is visible.
  private catchUp = new CatchUp('webkitSetPresentationMode' in HTMLVideoElement.prototype)
  private jumpedAt = -Infinity
  private jumps = 0
  // Pictures so far, and how many reports in a row said that too many came late.
  private drawn = { total: 0, dropped: 0 }
  private strained = 0
  private attempt = 0
  private previewTimer?: number
  private retryConnection?: number
  private closing: Closing = 'replaced'
  private lostAt = 0
  private warned = false
  private asking = false
  private target?: number
  private waiting = false
  private skipping?: number
  private loading = false
  // The next pause event is our own doing.
  private ours = false
  private dryAt = 0
  private stalled = false
  // Part of the call, which outlives a short gap in the room connection.
  calling = false
  // The room went on without waiting, so it has to hear again that this picture is still dry.
  private repeat = false
  now = () => performance.timeOrigin + performance.now() + this.offset
  get me() {
    return this.state?.people.find((p) => p.id === this.id)
  }
  constructor(
    public video: HTMLVideoElement,
    public id: string,
    public seat: Seat,
    private on: Listener,
  ) {
    const s = this.socket
    s.auth = (done) => done({ protocol: PROTOCOL, loaded: this.movie?.sample, call: this.calling })
    s.on('connect', () => {
      clearTimeout(this.dropping)
      clearTimeout(this.retryConnection)
      this.connected = true
      this.lostAt = 0
      if (this.warned) on.notify('')
      this.warned = this.stalled = false
      on.online(true)
      this.measure()
      if (this.movie) {
        s.emit('file', this.movie)
        if (this.unlocked) s.emit('ready', true)
      } else if (this.loading) s.emit('checking', true)
      if (this.held) s.emit('away', true)
    })
    s.on('disconnect', (reason) => {
      this.connected = false
      this.state = undefined
      this.cancelSkip()
      on.online(false)
      this.lostAt = Date.now()
      clearTimeout(this.start)
      this.dropping = window.setTimeout(() => this.freeze(), 3000)
      if (reason === 'io server disconnect') this.finish(this.farewell())
    })
    s.on('closed', (reason: Closing) => (this.closing = reason))
    s.on('connect_error', (err) => {
      // The PC runs a newer UsFlix than this page.
      if (err.message === 'update') return this.finish('UsFlix was updated. Reload this page to go on.')
      void this.checkRoom()
      if (!s.active) {
        if (err.message !== 'expired')
          on.notify(err.message + ' Close the other tab if it is still open.')
        clearTimeout(this.retryConnection)
        this.retryConnection = window.setTimeout(() => {
          if (!s.active && !this.over) s.connect()
        }, 3500)
      }
    })
    s.on('notes', on.notes)
    s.on('state', (state: State) => {
      const changed = state.clock.rev !== this.state?.clock.rev || !this.me?.online
      this.state = state
      this.waiting = false
      if (changed && state.clock.playing && this.stalled) {
        this.repeat = true
        this.dryAt = 0
      }
      // The room moved on to another movie, so this copy no longer counts.
      if (this.unlocked && state.film && !fits(state.film, this.movie ?? null)) {
        this.unlocked = false
        this.freeze()
        on.preview('off')
      }
      on.state(state)
      if (changed || (state.clock.playing && video.paused)) this.apply()
    })
    s.on('source', (movie: { url: string; movie: Movie } | null) => {
      if (this.seat !== 'pc' || this.source?.url === movie?.url) return
      if (movie) void this.load(pcMovie(movie))
      else this.unload()
    })
    video.addEventListener('pause', this.onPause)
    video.addEventListener('error', this.onError)
    document.addEventListener('visibilitychange', this.visibility)
    this.timers.push(window.setInterval(this.ping, 8000), window.setInterval(this.correct, 750))
    this.timers.push(window.setInterval(this.report, 15000))
    s.connect()
  }

  // Connection
  private ping = () => {
    const s = this.socket
    if (!s.connected) return
    const start = performance.now()
    s.timeout(3000).emit('time', (err: unknown, t: number) => {
      if (err || !s.connected) return
      const end = performance.now()
      const sample = { rtt: end - start, offset: t - performance.timeOrigin - (start + end) / 2 }
      // Each answer is wrong by at most half its way. More than that means that the clock of this
      // device stood still, for example while a phone slept, so the older answers are useless.
      if (this.samples.some((x) => Math.abs(x.offset - sample.offset) > (x.rtt + sample.rtt) / 2 + 50))
        this.samples = []
      this.samples.push(sample)
      // Three minutes. A shorter memory forgets the best answer, and the clock would wander.
      this.samples = this.samples.slice(-24)
      this.on.latency(Math.round(end - start))
      this.offset = this.samples.reduce((a, b) => (a.rtt < b.rtt ? a : b)).offset
      if (this.samples.length === 1 && this.state?.clock.playing) this.apply()
    })
  }
  // Percent of the pictures since the last look that this device could not draw in time.
  private lateness() {
    const { totalVideoFrames: total = 0, droppedVideoFrames: dropped = 0 } =
        this.video.getVideoPlaybackQuality?.() ?? {},
      before = this.drawn,
      count = total - before.total
    this.drawn = { total, dropped }
    // A hidden page draws nothing on purpose, and a new movie counts from zero.
    const late = document.hidden || count < 100 ? 0 : (100 * (dropped - before.dropped)) / count
    this.strained = late >= 15 ? this.strained + 1 : 0
    if (this.strained === 2)
      this.on.notify(
        'This movie is too heavy for this device, so it stutters. Close other apps, or ask the host for a 1080p MP4.',
      )
    return this.strained < 2 ? 0 : late
  }
  // Some numbers for the host's own report about how well this evening runs.
  private report = () => {
    const c = this.state?.clock,
      v = this.video
    if (!c?.playing || !this.connected || !this.unlocked || v.paused) return
    let ahead = 0
    for (let i = 0; i < v.buffered.length; i++)
      if (v.buffered.start(i) <= v.currentTime && v.buffered.end(i) > v.currentTime)
        ahead = v.buffered.end(i) - v.currentTime
    this.socket.emit('health', {
      ...{ drift: v.currentTime - position(c, this.now()), ahead },
      delay: this.samples.at(-1)?.rtt ?? 0,
      ...{ dropped: v.getVideoPlaybackQuality?.().droppedVideoFrames ?? 0, late: this.lateness() },
      jumps: this.jumps,
    })
  }
  private measure() {
    this.samples = []
    this.ping()
    for (const delay of [220, 550, 1200]) window.setTimeout(this.ping, delay)
  }
  private get back() {
    return this.seat === 'guest'
      ? 'ask the host for the invitation.'
      : this.seat === 'pc'
        ? 'open it from the UsFlix dashboard.'
        : 'scan the phone code on the PC again.'
  }
  private farewell() {
    if (this.closing === 'ended')
      return 'Movie night has ended. Your movie file is still on this device.'
    if (this.closing === 'removed') return 'The host removed this device from the room.'
    return 'This device is no longer in the room. To come back, ' + this.back
  }
  private finish(message: string) {
    clearTimeout(this.retryConnection)
    this.over = true
    this.socket.disconnect()
    this.freeze()
    this.on.notes([])
    this.on.notify(message)
  }
  // A restarted server no longer knows this device, so retrying would never succeed.
  private async checkRoom() {
    if (this.asking || this.over) return
    this.asking = true
    try {
      const r = await fetch('/api/me', { signal: AbortSignal.timeout(5000) })
      // After the PC stops, the public address still answers with an error page of its own.
      if (!r.ok) throw Error()
      if ((await r.json()).status !== 'in')
        this.finish('This room has ended. To come back, ' + this.back)
    } catch {
      if (this.lostAt && Date.now() - this.lostAt > 20000 && !this.warned && !this.connected) {
        this.warned = true
        this.on.notify(
          'Still trying to reach the room. If this lasts, ' +
            (this.seat === 'guest' ? this.back : 'check that UsFlix is running on the PC.'),
        )
      }
    }
    this.asking = false
  }

  // The movie file
  // Answers whether this browser could open it.
  async load(source: Source) {
    this.clear()
    this.loading = true
    this.source = source
    this.on.notify('')
    this.on.source(source, true)
    if (this.connected) this.socket.emit('checking', true)
    try {
      await metadata(this.video, source.url)
      const movie = await source.identify(this.video.duration)
      if (source !== this.source) return true
      this.movie = movie
      this.loading = false
      if (this.connected) this.socket.emit('file', movie)
      this.on.source(source, false)
      return true
    } catch {
      if (source !== this.source) return true
      this.broken()
      return false
    }
  }
  // The same movie from another place. Nobody else notices, and this device catches up.
  async swap(source: Source) {
    const old = this.source
    this.freeze()
    this.source = source
    old?.release()
    try {
      await metadata(this.video, source.url)
      if (source !== this.source) return
      this.apply()
    } catch {
      if (source === this.source) this.broken()
    }
  }
  unload() {
    this.clear()
    this.video.removeAttribute('src')
    this.video.load()
    if (this.connected) this.socket.emit('file', null)
    this.on.source(undefined, false)
  }
  private clear() {
    clearTimeout(this.previewTimer)
    clearTimeout(this.start)
    this.on.preview('off')
    this.freeze()
    this.loading = false
    this.unlocked = this.unplayable = false
    this.movie = undefined
    this.release()
    this.source?.release()
    this.source = undefined
  }
  private broken() {
    this.unload()
    this.on.notify(
      this.seat === 'pc'
        ? 'This PC cannot play the movie. Choose an MP4 with H.264 video and AAC sound on the dashboard.'
        : UNPLAYABLE,
    )
  }
  // For example a memory card taken out in the middle of the movie.
  private onError = () => {
    if (this.movie) this.broken()
  }

  // Following the group
  private freeze() {
    this.attempt++
    if (!this.video.paused) {
      this.ours = true
      this.video.pause()
    }
    this.video.playbackRate = 1
  }
  private hold() {
    if (this.held || !this.unlocked) return
    this.held = true
    clearTimeout(this.start)
    this.freeze()
    this.on.held(true)
    if (this.connected) this.socket.emit('away', true)
  }
  private release() {
    if (!this.held) return
    this.held = false
    this.on.held(false)
    if (this.connected) this.socket.emit('away', false)
  }
  // Runs inside a tap when the browser wants one before it plays sound again.
  rejoin() {
    this.release()
    this.apply()
  }
  private visibility = () => {
    // A phone stops the movie in the background. A PC goes on playing behind another window.
    if (!document.hidden) this.rejoin()
    else if (touch() && !document.pictureInPictureElement) this.hold()
  }
  // A call, headphones or the system stopped only this device, so nobody else has to stop.
  private onPause = () => {
    if (this.ours) {
      this.ours = false
      return
    }
    if (this.video.paused && !this.video.ended && this.state?.clock.playing && this.connected)
      this.hold()
  }
  resync() {
    this.measure()
    this.apply()
  }
  private apply() {
    clearTimeout(this.start)
    const c = this.state?.clock,
      v = this.video
    if (!c || !this.connected || !this.unlocked || !this.movie || this.held) return
    this.catchUp.reset()
    if (!c.playing) {
      this.freeze()
      if (Math.abs(v.currentTime - c.pos) > 0.03) v.currentTime = c.pos
      return
    }
    const run = () => {
      if (!this.unlocked || !this.connected || this.held) return
      const target = position(c, this.now())
      if (Math.abs(target - v.currentTime) > START * c.speed) this.jump(target, c.speed, true)
      if (v.playbackRate !== c.speed) v.playbackRate = c.speed
      const id = ++this.attempt
      this.ours = false
      if (v.paused)
        v.play().catch(() => {
          if (id === this.attempt) this.hold()
        })
    }
    const delay = c.at - this.now()
    if (delay > 0) {
      if (v.paused && Math.abs(c.pos - v.currentTime) > 0.06) v.currentTime = c.pos
      this.start = window.setTimeout(run, delay)
    } else run()
  }
  private correct = () => {
    const c = this.state?.clock,
      v = this.video
    if (!c || !this.connected || !this.unlocked || this.held) return
    this.watchSupply(c.playing && this.now() > c.at)
    if (!c.playing || v.seeking || v.ended || v.paused || v.readyState < 3 || this.now() < c.at) return
    const target = position(c, this.now()),
      { jump, factor } = this.catchUp.look((target - v.currentTime) / c.speed, performance.now())
    if (v.playbackRate !== c.speed * factor) v.playbackRate = c.speed * factor
    if (jump) this.jump(target, c.speed)
  }
  // The movie goes on while this device looks for the new place, so it aims a little ahead.
  private jump(target: number, speed: number, asked = false) {
    this.jumpedAt = performance.now()
    if (!asked) this.jumps++
    const learning = !asked || !this.source?.stream,
      ahead = this.catchUp.jumped(this.jumpedAt, asked, learning) * speed
    this.video.currentTime = Math.min(target + ahead, this.movie?.duration ?? Infinity)
  }
  // Tells the room when the picture runs dry, and when it is back.
  private watchSupply(playing: boolean) {
    // Looking for a new place in a file is not running dry. Otherwise one slow phone stops
    // everybody. A movie that still arrives may lack the scene, so there the room has to wait.
    const looking =
        !this.source?.stream && this.video.seeking && performance.now() - this.jumpedAt < 5000,
      dry = this.video.readyState < 3 && !this.video.ended && !looking
    if (!dry) {
      this.dryAt = 0
      if (this.stalled) this.socket.emit('stall', false)
      this.stalled = false
    } else if (playing && (!this.stalled || this.repeat)) {
      this.dryAt ||= performance.now()
      if (performance.now() - this.dryAt < 1400) return
      this.repeat = false
      this.stalled = true
      this.socket.emit('stall', true)
    }
  }

  // Shared controls
  async command(action: Command['action'], more: Partial<Command> = {}, again = true): Promise<Outcome> {
    const { state } = this
    if (!this.connected || !state?.film) return { error: 'unready' }
    if (action === 'seek') this.cancelSkip()
    this.waiting = true
    const cmd: Command = { ...more, action, rev: state.clock.rev, film: state.film.version }
    const outcome: Outcome = await this.socket
      .timeout(5000)
      .emitWithAck('command', cmd)
      .catch(() => ({ error: 'stale' }))
    this.waiting = false
    // Two people pressed at the same moment. The newest state arrived first, so try once more.
    const wanted = action === 'seek' || (action === 'pause' && this.state?.clock.playing)
    if (again && wanted && 'error' in outcome && outcome.error === 'stale')
      return this.command(action, more, false)
    return outcome
  }
  get controls() {
    return !!this.state && !!this.me && mayControl(this.state, this.me)
  }
  // Quick taps add up to one jump. Sent one by one, all but the first would reach the
  // server with an outdated revision on a slow connection and be ignored.
  skip(seconds: number) {
    if (!this.connected || !this.state?.film || !this.controls) return
    const { clock, film } = this.state
    const from = this.target ?? position(clock, this.now())
    this.target = Math.max(0, Math.min(from + seconds, film.duration))
    clearTimeout(this.skipping)
    this.skipping = window.setTimeout(this.sendSkip, 300)
  }
  private sendSkip = () => {
    if (this.waiting) {
      this.skipping = window.setTimeout(this.sendSkip, 100)
      return
    }
    if (this.target !== undefined) void this.command('seek', { pos: this.target })
    this.target = undefined
  }
  private cancelSkip() {
    clearTimeout(this.skipping)
    this.target = undefined
    this.waiting = false
  }

  // Picture and sound check
  private blocked() {
    clearTimeout(this.previewTimer)
    this.on.preview('off')
    this.freeze()
    this.on.notify('The preview did not start. Tap the button once more, or choose another file.')
  }
  // This call must begin directly inside a tap handler on iOS.
  async testSound() {
    const { movie } = this
    if (!movie) return
    clearTimeout(this.previewTimer)
    this.unplayable = false
    this.on.notify('')
    const attempt = ++this.attempt
    const current = () => movie === this.movie && !this.unlocked && attempt === this.attempt
    this.on.preview('starting')
    // A scene that is not here yet needs a moment to arrive.
    this.previewTimer = window.setTimeout(() => this.blocked(), this.source?.stream ? 30000 : 10000)
    try {
      this.video.muted = false
      this.video.currentTime = this.source?.stream
        ? this.state?.clock.pos || 0
        : Math.min(movie.duration * 0.1, 30)
      await this.video.play()
      if (!current()) return
      clearTimeout(this.previewTimer)
      this.on.preview('playing')
      this.previewTimer = window.setTimeout(() => {
        this.warnMissing()
        this.previewTimer = window.setTimeout(() => this.finishPreview(), 3500)
      }, 1500)
    } catch {
      if (current()) this.blocked()
    }
  }
  // Browsers can play one half of a file and stay silent about the other.
  private warnMissing() {
    const v = this.video as HTMLVideoElement & {
      webkitAudioDecodedByteCount?: number
      audioTracks?: { length: number }
    }
    const silent = v.webkitAudioDecodedByteCount === 0 || v.audioTracks?.length === 0
    this.unplayable = !v.videoHeight || silent
    if (this.unplayable)
      this.on.notify(
        (v.videoHeight ? 'No sound is playing' : 'No picture is showing') +
          ' on this device. The movie should be an MP4 with H.264 video and AAC sound.',
      )
  }
  finishPreview() {
    clearTimeout(this.previewTimer)
    this.freeze()
    this.video.currentTime = this.state?.clock.pos || 0
    this.on.preview('checked')
  }
  confirm() {
    if (!this.connected || !this.movie) return
    this.finishPreview()
    this.unlocked = true
    this.on.notify('')
    this.socket.emit('ready', true)
  }
  close() {
    this.socket.removeAllListeners()
    this.socket.disconnect()
    this.timers.forEach((n) => clearInterval(n))
    this.cancelSkip()
    for (const timer of [this.start, this.dropping, this.previewTimer, this.retryConnection])
      clearTimeout(timer)
    this.video.removeEventListener('pause', this.onPause)
    this.video.removeEventListener('error', this.onError)
    document.removeEventListener('visibilitychange', this.visibility)
    this.freeze()
    this.source?.release()
    this.source = undefined
  }
}
