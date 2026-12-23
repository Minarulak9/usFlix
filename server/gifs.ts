import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

const MAX_BYTES = 5 * 1024 * 1024,
  MAX_SIDE = 1024,
  MAX_FILES = 60
type Checked = { stamp: string; id: string; problem: string }

export function inspectGif(b: Buffer) {
  if (b.length < 14 || !/^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return 'not a GIF'
  const w = b.readUInt16LE(6),
    h = b.readUInt16LE(8)
  return !w || !h || w > MAX_SIDE || h > MAX_SIDE ? 'larger than 1024 pixels' : ''
}
// Phones only ever see content IDs. File names stay on this PC.
export class Gifs {
  ids: string[] = []
  skipped: string[] = []
  private paths = new Map<string, string>()
  private cache = new Map<string, Checked>()
  private pending?: Promise<void>
  constructor(private folder = 'media/gifs') {}
  has = (id: string) => this.paths.has(id)
  scan() {
    return (this.pending ??= this.read().finally(() => (this.pending = undefined)))
  }
  async load(id: string) {
    const path = this.paths.get(id)
    return path ? await readFile(path).catch(() => null) : null
  }
  private async read() {
    const entries = await readdir(this.folder, { withFileTypes: true }).catch(() => [])
    const names = entries
      .filter((f) => f.isFile() && /\.gif$/i.test(f.name))
      .map((f) => f.name)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    const paths = new Map<string, string>(),
      cache = new Map<string, Checked>(),
      skipped: string[] = []
    for (const name of names) {
      const path = join(this.folder, name)
      try {
        const info = await stat(path)
        const stamp = info.size + '-' + info.mtimeMs
        let item = this.cache.get(name)
        if (item?.stamp !== stamp) {
          item = { stamp, id: '', problem: 'larger than 5 MB' }
          if (info.size <= MAX_BYTES) {
            const bytes = await readFile(path)
            item.problem = inspectGif(bytes)
            item.id = createHash('sha256').update(bytes).digest('hex')
          }
        }
        cache.set(name, item)
        if (item.problem) skipped.push(name + ' is ' + item.problem)
        else if (paths.size < MAX_FILES || paths.has(item.id)) paths.set(item.id, path)
        else skipped.push(name + ' is over the ' + MAX_FILES + ' GIF limit')
      } catch {
        // The file moved or is still being copied. The next scan picks it up.
      }
    }
    this.paths = paths
    this.cache = cache
    this.skipped = skipped
    this.ids = [...paths.keys()]
  }
}
