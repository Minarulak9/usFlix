import { io } from 'socket.io-client'
import {
  position,
  rateFor,
  type State,
  type Role,
  type Note,
  type Movie,
  type Command,
  type Closing,
} from '../shared/room'

export async function inspect(file: File, duration: number): Promise<Movie> {
  if (!file.size || !Number.isFinite(duration) || duration <= 0 || duration > 86400)
    throw Error('Choose a playable MP4 file.')
  const samples = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const p = Math.floor(Math.max(file.size - 32768, 0) * f)
    return file.slice(p, p + 32768)
  })
  const bytes = await new Blob(samples).arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return {
    duration,
    bytes: file.size,
    sample: Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join(''),
  }
}

export class Player {
  socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true })
  state?: State
  movie?: Movie
  unlocked = false
  offset = 0
  connected = false
  // The seat is gone for good. Only a new link brings this phone back.
  over = false
  // The sound check found no sound or no picture in this file.
  unplayable = false
  private samples: { rtt: number; offset: number }[] = []
  private timers: number[] = []
  private start?: number
  private dropping?: number
  private stalling?: number
  private late = 0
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
  now = () => performance.timeOrigin + performance.now() + this.offset
  constructor(
    public video: HTMLVideoElement,
    public role: Role,
    public changed: (s: State) => void,
    public notify: (s: string) => void,
    public online: (b: boolean) => void,
    public notes: (n: Note[]) => void,
    public latency: (ms: number) => void,
    public preview: (value: 'off' | 'starting' | 'playing' | 'checked') => void,
  ) {
    const s = this.socket
    s.auth = (done) => done({ loaded: this.movie?.sample })
    const ping = () => {
      if (!s.connected) return
      const start = performance.now()
      s.timeout(3000).emit('time', (err: unknown, t: number) => {
        if (err || !s.connected) return
        const end = performance.now()
        this.samples.push({ rtt: end - start, offset: t - performance.timeOrigin - (start + end) / 2 })
        this.samples = this.samples.slice(-8)
        this.latency(Math.round(end - start))
        this.offset = this.samples.reduce((a, b) => (a.rtt < b.rtt ? a : b)).offset
        if (this.samples.length === 1 && this.state?.clock.playing) this.apply()
      })
    }
    s.on('connect', () => {
      clearTimeout(this.dropping)
      clearTimeout(this.retryConnection)
      this.connected = true
      this.lostAt = 0
      if (this.warned) this.notify('')
      this.warned = false
      this.online(true)
      this.samples = []
      ping()
      for (const delay of [220, 550, 1200]) window.setTimeout(ping, delay)
      if (this.movie) {
        s.emit('file', this.movie)
        if (this.unlocked) s.emit('ready', true)
      }
    })
    s.on('disconnect', (reason) => {
      this.connected = false
      this.state = undefined
      this.cancelSkip()
      this.online(false)
      this.lostAt = Date.now()
      clearTimeout(this.start)
      this.dropping = window.setTimeout(() => this.freeze(), 3000)
      if (reason === 'io server disconnect') {
        this.over = true
        this.freeze()
        this.notes([])
        this.notify(
          (this.closing === 'ended'
            ? 'Movie night has ended. Your movie file is still on this phone. Next time, '
            : 'This link was replaced. To come back, ') + this.renew,
        )
      }
    })
    s.on('closed', (reason: Closing) => (this.closing = reason))
    s.on('connect_error', (err) => {
      void this.checkRoom()
      if (!s.active) {
        this.notify(err.message + ' Close the other tab if it is still open.')
        clearTimeout(this.retryConnection)
        this.retryConnection = window.setTimeout(() => {
          if (!s.active) s.connect()
        }, 3500)
      }
    })
    s.on('notes', this.notes)
    s.on('state', (state: State) => {
      const changed = state.clock.rev !== this.state?.clock.rev || !this.state?.seats[this.role].online
      this.state = state
      this.waiting = false
      this.changed(state)
      if (changed || (state.clock.playing && video.paused)) this.apply()
    })
    video.addEventListener('pause', this.onPause)
    video.addEventListener('waiting', this.onWait)
    video.addEventListener('playing', this.playing)
    document.addEventListener('visibilitychange', this.visibility)
    this.timers.push(window.setInterval(ping, 8000), window.setInterval(this.correct, 750))
    s.connect()
  }
  private get renew() {
    return this.role === 'host' ? 'scan the new QR code on the PC.' : 'ask your partner for a new link.'
  }
  // A restarted server no longer knows this seat, so retrying would never succeed.
  private async checkRoom() {
    if (this.asking) return
    this.asking = true
    try {
      const r = await fetch('/api/me', { signal: AbortSignal.timeout(5000) })
      // After the PC stops, the public address still answers with an error page of its own.
      if (!r.ok) throw Error()
      if ((await r.json()).role === null) {
        clearTimeout(this.retryConnection)
        this.socket.disconnect()
        this.freeze()
        this.over = true
        this.notify('This room has ended. To come back, ' + this.renew)
      }
    } catch {
      if (this.lostAt && Date.now() - this.lostAt > 20000 && !this.warned && !this.connected) {
        this.warned = true
        this.notify(
          'Still trying to reach the room. If this lasts, ' +
            (this.role === 'host' ? 'check that UsFlix is running on the PC.' : this.renew),
        )
      }
    }
    this.asking = false
  }
  private freeze() {
    this.attempt++
    this.video.pause()
    this.video.playbackRate = 1
  }
  private onWait = () => {
    clearTimeout(this.stalling)
    this.stalling = window.setTimeout(() => {
      if (this.video.readyState < 3 && this.state?.clock.playing) this.blocked()
    }, 3500)
  }
  private playing = () => clearTimeout(this.stalling)
  private visibility = () => {
    if (document.hidden && this.state?.clock.playing) this.command('pause')
    else if (!document.hidden) this.apply()
  }
  private onPause = () => {
    if (
      this.video.paused &&
      !this.video.ended &&
      this.state?.clock.playing &&
      this.connected &&
      this.unlocked
    )
      this.command('pause')
  }
  // Quick taps add up to one jump. Sent one by one, all but the first would reach the
  // server with an outdated revision on a slow connection and be ignored.
  skip(seconds: number) {
    if (!this.connected || !this.state) return
    const end = Math.min(
      this.state.seats.host.file?.duration ?? 0,
      this.state.seats.guest.file?.duration ?? 0,
    )
    this.target = Math.max(0, Math.min((this.target ?? this.video.currentTime) + seconds, end))
    clearTimeout(this.skipping)
    this.skipping = window.setTimeout(this.sendSkip, 300)
  }
  private sendSkip = () => {
    if (this.waiting) {
      this.skipping = window.setTimeout(this.sendSkip, 100)
      return
    }
    if (this.target !== undefined) this.command('seek', this.target)
    this.target = undefined
  }
  private cancelSkip() {
    clearTimeout(this.skipping)
    this.target = undefined
    this.waiting = false
  }
  command(action: Command['action'], pos?: number) {
    if (!this.connected || !this.state) return
    if (action === 'seek') this.cancelSkip()
    this.waiting = true
    this.socket.emit('command', { action, pos, rev: this.state.clock.rev })
  }
  private blocked() {
    clearTimeout(this.previewTimer)
    this.preview('off')
    this.unlocked = false
    this.freeze()
    this.notify('Playback paused. Check the picture and sound to continue.')
    if (this.connected) this.socket.emit('ready', false)
  }
  reset() {
    clearTimeout(this.previewTimer)
    this.preview('off')
    this.unlocked = false
    this.unplayable = false
    this.movie = undefined
    this.freeze()
    clearTimeout(this.start)
    if (this.connected) this.socket.emit('checking', false)
  }
  // This call must begin directly inside a tap handler on iOS.
  async testSound() {
    const file = this.movie
    if (!file) return
    clearTimeout(this.previewTimer)
    this.unplayable = false
    this.notify('')
    const attempt = ++this.attempt
    this.preview('starting')
    this.previewTimer = window.setTimeout(() => this.blocked(), 10000)
    try {
      this.video.muted = false
      this.video.currentTime = Math.min(file.duration * 0.1, 30)
      await this.video.play()
      if (file !== this.movie || this.unlocked || attempt !== this.attempt) return
      clearTimeout(this.previewTimer)
      this.preview('playing')
      this.previewTimer = window.setTimeout(() => {
        this.warnMissing()
        this.previewTimer = window.setTimeout(() => this.finishPreview(), 3500)
      }, 1500)
    } catch {
      if (file === this.movie && !this.unlocked && attempt === this.attempt) this.blocked()
    }
  }
  // Browsers can play one half of a file and stay silent about the other.
  private warnMissing() {
    const v = this.video as HTMLVideoElement & {
      webkitAudioDecodedByteCount?: number
      audioTracks?: { length: number }
    }
    const advice = ' on this phone. You both need an MP4 with H.264 video and AAC sound.'
    const silent = v.webkitAudioDecodedByteCount === 0 || v.audioTracks?.length === 0
    this.unplayable = !v.videoHeight || silent
    if (this.unplayable)
      this.notify((v.videoHeight ? 'No sound is playing' : 'No picture is showing') + advice)
  }
  finishPreview() {
    this.attempt++
    clearTimeout(this.previewTimer)
    this.video.pause()
    this.video.currentTime = this.state?.clock.pos || 0
    this.preview('checked')
  }
  confirm() {
    if (!this.connected || !this.movie) return
    this.finishPreview()
    this.unlocked = true
    this.notify('')
    this.socket.emit('ready', true)
  }
  private apply() {
    clearTimeout(this.start)
    const c = this.state?.clock,
      v = this.video
    if (!c || !this.connected || !this.unlocked || !this.movie) return
    this.late = 0
    if (!c.playing) {
      this.freeze()
      if (Math.abs(v.currentTime - c.pos) > 0.03) v.currentTime = c.pos
      return
    }
    const run = () => {
      if (!this.unlocked || !this.connected) return
      const target = position(c, this.now())
      if (Math.abs(target - v.currentTime) > 0.06) v.currentTime = target
      v.playbackRate = 1
      const id = ++this.attempt
      if (v.paused)
        v.play().catch(() => {
          if (id === this.attempt) this.blocked()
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
    if (
      !c?.playing ||
      !this.connected ||
      !this.unlocked ||
      v.seeking ||
      v.ended ||
      v.paused ||
      v.readyState < 3 ||
      this.now() < c.at
    )
      return
    const target = position(c, this.now()),
      d = target - v.currentTime
    if (Math.abs(d) > 0.5) {
      v.playbackRate = 1
      v.currentTime = target
      this.late = 0
    } else {
      this.late = Math.abs(d) < 0.1 ? 0 : this.late + 1
      const rate = this.late >= 2 ? rateFor(d) : 1
      if (v.playbackRate !== rate) v.playbackRate = rate
    }
  }
  close() {
    this.socket.removeAllListeners()
    this.socket.disconnect()
    this.timers.forEach((n) => clearInterval(n))
    this.cancelSkip()
    clearTimeout(this.start)
    clearTimeout(this.dropping)
    clearTimeout(this.stalling)
    clearTimeout(this.previewTimer)
    clearTimeout(this.retryConnection)
    this.video.removeEventListener('pause', this.onPause)
    this.video.removeEventListener('waiting', this.onWait)
    this.video.removeEventListener('playing', this.playing)
    document.removeEventListener('visibilitychange', this.visibility)
    this.freeze()
  }
}
