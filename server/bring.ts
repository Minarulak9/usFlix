// Brings places, unsent surprises and GIFs from an older UsFlix folder. Everything is read from a
// copy, so the old folder is never changed.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { inspectGif } from './gifs.ts'
import { History } from './history.ts'
import { jpegSize, type Surprises } from './surprises.ts'
import type { Brought } from '../shared/desk.ts'

export type Own = {
  history: History
  surprises: Surprises
  // Where this copy keeps its things.
  database: string
  gifs: string
  photos: string
}
export class BringError extends Error {
  code: 'missing' | 'same' | 'failed'
  constructor(code: 'missing' | 'same' | 'failed') {
    super(code)
    this.code = code
  }
}
const list = (folder: string) => {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}
// Somebody may choose the folder itself or the data folder inside it.
export function oldFolder(path: string) {
  for (const folder of [resolve(path), dirname(resolve(path))])
    if (existsSync(join(folder, 'data', 'playback.sqlite'))) return folder
  throw new BringError('missing')
}
export function bring(path: string, own: Own, now = new Date()): Brought {
  const old = oldFolder(path),
    source = join(old, 'data', 'playback.sqlite'),
    home = dirname(resolve(own.database)),
    copy = join(home, 'bringing-' + process.pid + '.sqlite')
  if (resolve(source).toLowerCase() === resolve(own.database).toLowerCase()) throw new BringError('same')
  const { db } = own.history,
    added: string[] = []
  let from: DatabaseSync | undefined
  try {
    mkdirSync(join(home, 'backups'), { recursive: true })
    // The files next to it hold changes that SQLite has not merged yet.
    for (const end of ['', '-wal', '-journal'])
      if (existsSync(source + end)) copyFileSync(source + end, copy + end)
    // Opening the copy also brings an older layout up to date.
    from = new History(copy).db
    // The state before, in case somebody wants it back.
    const backup = join(home, 'backups', now.toISOString().replace(/[:.]/g, '-') + '.sqlite')
    db.prepare('VACUUM INTO ?').run(backup)

    const has = (name: string) =>
      !!from!.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
    const photo = (id: unknown) => {
      if (typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)) return null
      const file = join(old, 'media', 'surprises', id + '.jpg'),
        target = join(own.photos, id + '.jpg')
      if (existsSync(target)) return id
      if (!existsSync(file) || statSync(file).size > 2 * 1024 * 1024 || !jpegSize(readFileSync(file)))
        return null
      mkdirSync(own.photos, { recursive: true })
      copyFileSync(file, target)
      added.push(target)
      return id
    }
    let places = 0
    db.exec('BEGIN IMMEDIATE')
    // The newer place wins, so bringing the same folder twice changes nothing.
    const place = db.prepare(`INSERT INTO progress (movie, seconds, title, duration, updated)
      VALUES (?,?,?,?,?) ON CONFLICT (movie) DO UPDATE SET seconds = excluded.seconds,
      title = excluded.title, duration = excluded.duration, updated = excluded.updated
      WHERE excluded.updated > progress.updated`)
    for (const p of from.prepare('SELECT * FROM progress').all() as any[])
      places += Number(place.run(p.movie, p.seconds, p.title, p.duration, p.updated).changes)
    if (!own.history.name()) {
      const name = from.prepare("SELECT value FROM profile WHERE name = 'host'").get()?.value
      if (name) db.prepare("INSERT OR REPLACE INTO profile VALUES ('host', ?)").run(name)
    }
    if (has('traffic'))
      // Both may have counted in the same month. The bigger number is the safer guess.
      for (const t of from.prepare('SELECT * FROM traffic').all() as any[])
        db.prepare(
          `INSERT INTO traffic VALUES (?,?,?) ON CONFLICT (month) DO UPDATE SET
           bytes = max(bytes, excluded.bytes), requests = max(requests, excluded.requests)`,
        ).run(t.month, t.bytes, t.requests)
    const plans = has('surprises')
      ? own.surprises.adopt(from.prepare('SELECT * FROM surprises').all() as any[], photo)
      : { count: 0, done() {} }
    db.exec('COMMIT')
    plans.done()

    let gifs = 0
    const theirs = join(old, 'media', 'gifs')
    for (const name of list(theirs)) {
      const file = join(theirs, name),
        target = join(own.gifs, name)
      if (!/\.gif$/i.test(name) || existsSync(target) || statSync(file).size > 5 * 1024 * 1024) continue
      if (inspectGif(readFileSync(file))) continue
      mkdirSync(own.gifs, { recursive: true })
      copyFileSync(file, target)
      gifs++
    }
    return { places, gifs, surprises: plans.count, key: false }
  } catch (err) {
    if (db.isTransaction) {
      db.exec('ROLLBACK')
      for (const file of added) rmSync(file, { force: true })
    }
    throw err instanceof BringError ? err : new BringError('failed')
  } finally {
    from?.close()
    for (const end of ['', '-wal', '-shm', '-journal']) rmSync(copy + end, { force: true })
  }
}
