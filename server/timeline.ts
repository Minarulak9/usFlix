import {
  type State,
  type Seat,
  type Role,
  type Command,
  type Movie,
  ready,
  position,
} from '../shared/room.js'

const empty = (): Seat => ({ online: false, file: null, ready: false })
export class Room {
  state: State = {
    seats: { host: empty(), guest: empty() },
    clock: { rev: 0, at: 0, pos: 0, playing: false, started: false },
    reason: '',
    resume: 0,
    details: { title: '', download: '' },
  }
  duration() {
    return Math.min(
      this.state.seats.host.file?.duration ?? 0,
      this.state.seats.guest.file?.duration ?? 0,
    )
  }
  hold(reason: string, now = Date.now()) {
    const c = this.state.clock
    c.pos = Math.min(position(c, now), this.duration())
    c.at = now
    c.playing = false
    c.rev++
    this.state.reason = reason
  }
  setFile(role: Role, file: Movie | null) {
    if (
      file !== null &&
      (!file ||
        !Number.isSafeInteger(file.bytes) ||
        file.bytes <= 0 ||
        !Number.isFinite(file.duration) ||
        file.duration <= 0 ||
        file.duration > 86400 ||
        typeof file.sample !== 'string' ||
        !/^([0-9a-f]{64})$/.test(file.sample))
    )
      return false
    const seat = this.state.seats[role]
    seat.checking = false
    seat.reselect = false
    if (
      seat.file?.sample !== file?.sample ||
      seat.file?.bytes !== file?.bytes ||
      seat.file?.duration !== file?.duration
    ) {
      this.hold('')
      this.state.resume = 0
      Object.assign(this.state.clock, { started: false, pos: 0 })
      seat.file = file && { bytes: file.bytes, sample: file.sample, duration: file.duration }
      seat.ready = false
    }
    return true
  }
  command(role: Role, cmd: Command, now = Date.now()) {
    const c = this.state.clock
    if (!cmd || cmd.rev !== c.rev) return false
    const pauses = {
      pause: '',
      break: 'Taking a break. Play when you’re both back.',
      listen: 'Paused for a voice message.',
    }
    if (cmd.action === 'pause' || cmd.action === 'break' || cmd.action === 'listen') {
      if (!c.started) return false
      this.hold(pauses[cmd.action], now)
      return true
    }
    if (!ready(this.state)) return false
    if ((cmd.action === 'play' || cmd.action === 'resume') && !c.playing) {
      if (!c.started && role !== 'host') return false
      if (cmd.action === 'resume') {
        if (c.started || !this.state.resume) return false
        c.pos = this.state.resume
      }
      this.state.resume = 0
      if (c.pos >= this.duration() - 0.05) c.pos = 0
      c.at = now + (c.started ? 350 : 3000)
      c.started = true
      c.playing = true
    } else if (
      cmd.action === 'seek' &&
      c.started &&
      typeof cmd.pos === 'number' &&
      Number.isFinite(cmd.pos)
    ) {
      c.pos = Math.max(0, Math.min(cmd.pos, this.duration()))
      c.at = now
      if (c.pos >= this.duration()) c.playing = false
    } else return false
    c.rev++
    this.state.reason = ''
    return true
  }
}
