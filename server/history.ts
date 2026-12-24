import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { position, type State } from '../shared/room.ts'
import type { Place } from '../shared/desk.ts'

// A full or broken disk must not end the movie for everybody. What cannot be written is skipped,
// and the dashboard says so until writing works again.
export const disk = { failing: false, changed: (_failing: boolean) => {} }
export function attempt(write: () => unknown) {
  let failing = false
  try {
    write()
  } catch {
    failing = true
  }
  if (disk.failing !== failing) disk.changed((disk.failing = failing))
  return !failing
}

// Keeps places in movies on this PC. Never store file names, paths, links, people or messages.
// The title is only what the host typed or accepted for the room.
export class History {
  readonly db: DatabaseSync
  constructor(path = 'data/playback.sqlite') {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec('CREATE TABLE IF NOT EXISTS progress (movie TEXT PRIMARY KEY, seconds REAL NOT NULL)')
    this.db.exec('CREATE TABLE IF NOT EXISTS profile (name TEXT PRIMARY KEY, value TEXT NOT NULL)')
    const known = new Set(
      this.db
        .prepare('PRAGMA table_info(progress)')
        .all()
        .map((c) => c.name),
    )
    for (const [name, type] of [
      ['title', "TEXT NOT NULL DEFAULT ''"],
      ['duration', 'REAL NOT NULL DEFAULT 0'],
      ['updated', 'INTEGER NOT NULL DEFAULT 0'],
    ])
      if (!known.has(name)) this.db.exec(`ALTER TABLE progress ADD COLUMN ${name} ${type}`)
  }
  private key = ({ film }: State) => film && film.sample + '-' + film.bytes
  // The host's own display name.
  name() {
    return String(this.db.prepare("SELECT value FROM profile WHERE name = 'host'").get()?.value ?? '')
  }
  rename(value: string) {
    this.db.prepare("INSERT OR REPLACE INTO profile VALUES ('host', ?)").run(value)
  }
  read(state: State) {
    const id = this.key(state)
    if (!id) return 0
    const saved = this.db.prepare('SELECT seconds FROM progress WHERE movie = ?').get(id)
    const seconds = Number(saved?.seconds ?? 0)
    return seconds < state.film!.duration - 1 ? seconds : 0
  }
  // The title the host gave this movie last time.
  titleOf(movie: { sample: string; bytes: number }) {
    const saved = this.db
      .prepare('SELECT title FROM progress WHERE movie = ?')
      .get(movie.sample + '-' + movie.bytes)
    return String(saved?.title ?? '')
  }
  save(state: State, now = Date.now()) {
    const id = this.key(state)
    if (!id || !state.clock.started) return
    const { title, duration } = state.film!,
      seconds = position(state.clock, now)
    if (seconds < 1 || seconds >= duration - 1) return void attempt(() => this.remove(id))
    attempt(() =>
      this.db
        .prepare(
          'INSERT OR REPLACE INTO progress (movie, seconds, title, duration, updated) VALUES (?,?,?,?,?)',
        )
        .run(id, seconds, title, duration, now),
    )
  }
  // Movies saved by an older version have no title, so there is nothing to show for them.
  places(): Place[] {
    return this.db
      .prepare(
        `SELECT movie AS id, title, duration, seconds, updated FROM progress
         WHERE title <> '' ORDER BY updated DESC LIMIT 12`,
      )
      .all() as Place[]
  }
  remove(id: string) {
    this.db.prepare('DELETE FROM progress WHERE movie = ?').run(id)
  }
  clear() {
    this.db.exec('DELETE FROM progress')
  }
  close() {
    this.db.close()
  }
}
