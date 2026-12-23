import { io } from 'socket.io-client'
import {
  position,
  rateFor,
  type State,
  type Role,
  type Note,
  type Movie,
  type Command,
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
  private samples: { rtt: number; offset: number }[] = []
  private timers: number[] = []
  private start?: number
  private dropping?: number
  private stalling?: number
  private late = 0
  private attempt = 0
  now = () => performance.timeOrigin + performance.now() + this.offset
  constructor(
    public video: HTMLVideoElement,
    public role: Role,
    public changed: (s: State) => void,
    public notify: (s: string) => void,
    public online: (b: boolean) => void,
    public notes: (n: Note[]) => void,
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
        this.offset = this.samples.reduce((a, b) => (a.rtt < b.rtt ? a : b)).offset
      })
    }
    s.on('connect', () => {
      clearTimeout(this.dropping)
      this.connected = true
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
      this.online(false)
      clearTimeout(this.start)
      this.dropping = window.setTimeout(() => this.freeze(), 3000)
      if (reason === 'io server disconnect') {
        this.freeze()
        this.notes([])
        this.notify('This invitation was closed. Ask for a new link.')
      }
    })
    s.on('connect_error', (err) => {
      if (!s.active) this.notify(err.message + ' Close the other tab and refresh.')
    })
    s.on('notes', this.notes)
    s.on('state', (state: State) => {
      const changed = state.clock.rev !== this.state?.clock.rev || !this.state?.seats[this.role].online
      this.state = state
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
  command(action: Command['action'], pos?: number) {
    if (!this.connected || !this.state) return
    this.socket.volatile.emit('command', { action, pos, rev: this.state.clock.rev })
  }
  private blocked() {
    this.unlocked = false
    this.freeze()
    this.notify('Playback was interrupted. Tap Enable playback to continue.')
    if (this.connected) this.socket.emit('ready', false)
  }
  reset() {
    this.unlocked = false
    this.movie = undefined
    this.freeze()
    clearTimeout(this.start)
    if (this.connected && this.state?.seats[this.role].file) this.socket.emit('ready', false)
  }
  // This call must begin directly inside a tap handler on iOS.
  async enable() {
    const file = this.movie
    if (!file) return
    try {
      this.video.muted = false
      await this.video.play()
      if (file !== this.movie) return
      this.video.pause()
      this.video.currentTime = this.state?.clock.pos || 0
      this.unlocked = true
      this.notify('')
      if (this.connected) this.socket.emit('ready', true)
    } catch {
      if (file === this.movie) this.blocked()
    }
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
    if (delay > 0) this.start = window.setTimeout(run, delay)
    else run()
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
    clearTimeout(this.start)
    clearTimeout(this.dropping)
    clearTimeout(this.stalling)
    this.video.removeEventListener('pause', this.onPause)
    this.video.removeEventListener('waiting', this.onWait)
    this.video.removeEventListener('playing', this.playing)
    document.removeEventListener('visibilitychange', this.visibility)
    this.freeze()
  }
}
