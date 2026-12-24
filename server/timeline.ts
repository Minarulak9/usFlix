import {
  active,
  fits,
  isHost,
  mayControl,
  position,
  speeds,
  unready,
  watching,
  type Command,
  type Film,
  type Movie,
  type Outcome,
  type Person,
  type Seat,
  type State,
} from '../shared/room.js'

const COUNTDOWN = 3000,
  LEAD = 350
export const validMovie = (file: any): file is Movie =>
  !!file &&
  Number.isSafeInteger(file.bytes) &&
  file.bytes > 0 &&
  Number.isFinite(file.duration) &&
  file.duration > 0 &&
  file.duration <= 86400 &&
  typeof file.sample === 'string' &&
  /^[0-9a-f]{64}$/.test(file.sample)

// The PC owns the movie clock. Every change goes through here, and nothing here waits.
export class Room {
  state: State = {
    call: [],
    film: null,
    people: [],
    clock: { rev: 0, at: 0, pos: 0, playing: false, started: false, speed: 1 },
    reason: '',
    resume: 0,
    settings: { control: 'everyone', share: false, call: true, extras: true },
  }
  // Devices the movie is waiting for because their picture ran dry, and since when.
  private stalled = new Set<string>()
  private stalledAt = 0
  // A device that held everybody up too long is not waited for again until it recovers.
  private passed = new Set<string>()
  // Whoever the movie stopped for, until it goes on.
  private absent = ''

  find = (id: string) => this.state.people.find((p) => p.id === id)
  duration = () => this.state.film?.duration ?? 0
  add(id: string, name: string, seat: Seat, remote = false) {
    const person: Person = {
      ...{ id, name, seat, remote, online: false, away: false },
      ...{ file: null, ready: false, checking: false, fetching: false, reselect: false },
    }
    this.state.people.push(person)
    return person
  }
  remove(id: string, now = Date.now()) {
    const person = this.find(id)
    if (!person) return
    const was = active(this.state, person)
    this.state.people = this.state.people.filter((p) => p !== person)
    this.passed.delete(id)
    this.lost(person, was, now)
  }
  hold(reason: string, now = Date.now()) {
    const c = this.state.clock
    c.pos = Math.min(position(c, now), this.duration())
    c.at = now
    c.playing = false
    c.rev++
    this.state.reason = reason
    this.stalled.clear()
  }
  private run(now: number, lead = LEAD) {
    const c = this.state.clock
    c.at = now + lead
    c.playing = true
    c.rev++
    this.state.reason = ''
    this.absent = ''
    this.stalled.clear()
  }
  setFilm(film: Film | null) {
    const s = this.state,
      moved = !fits(s.film, film)
    s.film = film
    if (!moved) return
    this.hold('')
    Object.assign(s.clock, { started: false, pos: 0, speed: 1 })
    s.resume = 0
    this.passed.clear()
    for (const p of s.people) if (!fits(film, p.file)) p.ready = false
  }
  setFile(id: string, file: Movie | null, now = Date.now()) {
    const p = this.find(id),
      { film } = this.state
    if (!p || p.remote || (file !== null && !validMovie(file))) return false
    const was = active(this.state, p)
    p.checking = p.fetching = p.reselect = false
    if (!fits(file, p.file)) {
      p.file = file && {
        bytes: file.bytes,
        sample: file.sample,
        duration: file.duration,
      }
      p.ready = false
      // Without a movie from the PC, the host's own device decides what is watched.
      if (p.file && isHost(p) && film?.source !== 'pc')
        this.setFilm({
          ...p.file,
          version: p.file.sample.slice(0, 32),
          title: film?.title ?? '',
          source: 'device',
        })
    }
    this.lost(p, was, now)
    return true
  }
  // Runs a change on one person and lets the group react if they can no longer watch.
  change(id: string, edit: (p: Person) => void, now = Date.now()) {
    const s = this.state,
      p = this.find(id)
    if (!p) return
    const was = active(s, p)
    edit(p)
    this.lost(p, was, now)
    if (this.absent === id && !s.clock.playing && active(s, p)) {
      this.absent = ''
      s.reason = p.name + ' is back. Press play to go on.'
    }
  }
  // Two people wait for each other. A bigger group goes on, and a single viewer never plays
  // to an empty room.
  lost(p: Person, was: boolean, now = Date.now()) {
    const s = this.state,
      left = watching(s)
    if (this.stalled.delete(p.id) && !this.stalled.size) return this.recovered(now)
    if (!was || !s.clock.playing || left.includes(p)) return
    if (left.length > 1) return
    this.hold(left.length ? p.name + ' is away. Press play to go on, or wait for them.' : '', now)
    this.absent = p.id
  }
  // The picture of an active viewer ran dry, or came back.
  stall(id: string, on: boolean, now = Date.now()) {
    const s = this.state,
      p = this.find(id)
    if (!p) return false
    if (!on) {
      this.passed.delete(id)
      if (!this.stalled.delete(id)) return false
      if (!this.stalled.size) this.recovered(now)
      return true
    }
    if (this.passed.has(id) || this.stalled.has(id) || !active(s, p)) return false
    const waiting = !s.clock.playing && this.stalled.size > 0
    if ((!s.clock.playing && !waiting) || now < s.clock.at) return false
    if (waiting) this.stalled.add(id)
    else {
      this.hold(p.name + '’s video is catching up. The movie goes on by itself.', now)
      this.stalled.add(id)
      this.stalledAt = now
    }
    return true
  }
  private recovered(now: number) {
    if (watching(this.state).length) this.run(now)
    else this.hold('', now)
  }
  // This PC was asleep, so nobody saw what the clock counted since then.
  slept(since: number) {
    if (!this.state.clock.playing) return false
    this.hold('The PC was asleep. Press play to go on.', since)
    return true
  }
  // Called regularly. Returns whether anything changed.
  tick(now = Date.now()) {
    const c = this.state.clock
    if (this.stalled.size && now - this.stalledAt > 15000) {
      for (const id of this.stalled) this.passed.add(id)
      this.recovered(now)
      return true
    }
    if (c.playing && position(c, now) >= this.duration()) {
      this.hold('Movie finished', now)
      return true
    }
    return false
  }
  // Without a person, the command comes from the dashboard on the PC.
  command(id: string | null, cmd: Command, now = Date.now()): Outcome {
    const s = this.state,
      c = s.clock,
      by = id === null ? null : this.find(id)
    if (!cmd || typeof cmd !== 'object') return { error: 'invalid' }
    if (by === undefined || (by && !mayControl(s, by))) return { error: 'denied' }
    if (cmd.rev !== c.rev || cmd.film !== s.film?.version) return { error: 'stale' }
    const { action } = cmd
    if (action === 'pause' || action === 'break' || action === 'listen') {
      if (!c.started) return { error: 'invalid' }
      const who = by?.name ?? 'The host'
      this.hold(
        {
          pause: '',
          break: 'Taking a break. Press play when everybody is back.',
          listen: who + ' is listening to a voice message.',
        }[action],
        now,
      )
      return { ok: true }
    }
    if (action === 'speed') {
      if (!speeds.includes(cmd.speed as never)) return { error: 'invalid' }
      // Keeps the running countdown and position.
      if (now > c.at) {
        c.pos = Math.min(position(c, now), this.duration())
        c.at = now
      }
      c.speed = cmd.speed!
      c.rev++
      return { ok: true }
    }
    if (!watching(s).length) return { error: 'unready' }
    if (action === 'play' || action === 'resume') {
      if (c.playing || (action === 'resume' && (c.started || !s.resume))) return { error: 'invalid' }
      if (!c.started) {
        if (by && !isHost(by)) return { error: 'denied' }
        if (unready(s).length && cmd.partial !== true) return { error: 'waiting' }
        if (action === 'resume') c.pos = s.resume
      }
      s.resume = 0
      // Going on without the devices that were holding everybody up.
      for (const slow of this.stalled) this.passed.add(slow)
      if (c.pos >= this.duration() - 0.05) c.pos = 0
      const first = !c.started
      c.started = true
      this.run(now, first ? COUNTDOWN : LEAD)
      return { ok: true }
    }
    if (action !== 'seek' || !c.started || typeof cmd.pos !== 'number' || !Number.isFinite(cmd.pos))
      return { error: 'invalid' }
    c.pos = Math.max(0, Math.min(cmd.pos, this.duration()))
    c.at = now
    // The movie only waited for a slow picture, so it goes on from the new place.
    if (this.stalled.size && c.pos < this.duration()) {
      this.run(now)
      return { ok: true }
    }
    if (c.pos >= this.duration()) c.playing = false
    c.rev++
    s.reason = ''
    this.stalled.clear()
    return { ok: true }
  }
}
