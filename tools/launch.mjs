// Prepares and starts UsFlix. Used by "Start UsFlix.cmd".
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { get } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..'))
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 13)) {
  console.error('UsFlix needs Node.js 24 LTS. This PC has ' + process.version + '.')
  console.error('Install it from https://nodejs.org and start UsFlix again.')
  process.exit(1)
}
const modified = (path) => (existsSync(path) ? statSync(path).mtimeMs : 0)
const newest = (path) =>
  statSync(path).isDirectory()
    ? Math.max(0, ...readdirSync(path).map((name) => newest(join(path, name))))
    : modified(path)
function run(command, problem) {
  try {
    execSync(command, { stdio: 'inherit' })
  } catch {
    console.error('\n' + problem)
    process.exit(1)
  }
}
const desk = 'http://127.0.0.1:' + (process.env.DESK_PORT || 4170)
// Uses a plain request, because exiting right after fetch() can crash Node on Windows.
const running = await new Promise((done) => {
  const req = get(desk + '/health', { agent: false, timeout: 2000 }, (res) => {
    let text = ''
    res.on('data', (part) => (text += part))
    res.on('error', () => done(false))
    res.on('end', () => done(text === '{"app":"usflix"}'))
  })
  req.on('timeout', () => req.destroy())
  req.on('error', () => done(false))
})
// Never reinstall or rebuild under a movie night that is already running.
if (!running) {
  // npm writes its own record right after installing, so allow a small difference.
  if (modified('package-lock.json') > modified('node_modules/.package-lock.json') + 60000) {
    console.log('Installing what UsFlix needs. This happens once after an update.')
    run('npm ci --no-audit --no-fund', 'Could not install. Check the internet connection and retry.')
  }
  const sources = ['client', 'desk', 'server', 'shared', 'package.json', 'tsconfig.json']
  if (Math.max(...sources.map(newest)) > modified('dist/site/index.html')) {
    console.log('Preparing the latest version.')
    run('npm run build', 'Could not prepare UsFlix. The error is shown above.')
    // The Windows part is optional. Without it a movie is chosen by typing its path.
    run('npm run helper', 'Could not prepare the Windows helper. The error is shown above.')
  }
}
await import('../dist/server/main.js')
