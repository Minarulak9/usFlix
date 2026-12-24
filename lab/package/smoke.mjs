// Runs inside the packaged folder with the bundled Node and an almost empty environment.
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { rmSync } from 'node:fs'

const here = (name) => fileURLToPath(new URL(name, import.meta.url)),
  file = here('./smoke.sqlite'),
  db = new DatabaseSync(file)
db.exec('CREATE TABLE t (name TEXT); INSERT INTO t VALUES (\'Привет ❤\')')
const sqlite = db.prepare('SELECT name, sqlite_version() AS version FROM t').get()
db.close()
rmSync(file)

// Loading is enough. This never opens an address.
const ngrok = await import('@ngrok/ngrok')
const helper = spawn(here('./usflix-helper.exe'), { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true })
const [ready] = await once(helper.stdout, 'data')
helper.stdin.end()
const [code] = await once(helper, 'exit')
const report = {
  node: process.version,
  arch: process.arch,
  runtime: process.execPath === here('./node.exe'),
  sqlite: sqlite.name === 'Привет ❤' && sqlite.version,
  ngrok: typeof ngrok.forward === 'function',
  helper: String(ready).includes('ready') && code === 0,
}
console.log(JSON.stringify(report))
process.exit(Object.values(report).every(Boolean) ? 0 : 1)
