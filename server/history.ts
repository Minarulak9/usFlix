import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { matches, position, type State } from '../shared/room.js'

// Never store movie names, paths, links, voice notes or session credentials here.
export class History {
  readonly db: DatabaseSync
  constructor(path = 'data/playback.sqlite') {
    if (path !== ':memory:') mkdirSync('data', { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec('CREATE TABLE IF NOT EXISTS progress (movie TEXT PRIMARY KEY, seconds REAL NOT NULL)')
  }
  private key(state: State) {
    const film = state.seats.host.file
    return film && matches(state) ? film.sample + '-' + film.bytes : null
  }
  read(state: State) {
    const id = this.key(state)
    if (!id) return 0
    const saved = this.db.prepare('SELECT seconds FROM progress WHERE movie = ?').get(id)
    const seconds = Number(saved?.seconds ?? 0)
    return seconds < state.seats.host.file!.duration - 1 ? seconds : 0
  }
  save(state: State, now = Date.now()) {
    const id = this.key(state)
    if (!id || !state.clock.started) return
    const seconds = position(state.clock, now)
    if (seconds < 1 || seconds >= state.seats.host.file!.duration - 1) {
      this.db.prepare('DELETE FROM progress WHERE movie = ?').run(id)
    } else {
      this.db.prepare('INSERT OR REPLACE INTO progress VALUES (?,?)').run(id, seconds)
    }
  }
  clear() {
    this.db.exec('DELETE FROM progress')
  }
  close() {
    this.db.close()
  }
}
