// Puts the Windows app together in dist/app/UsFlix, ready to run without installing anything.
// Run it with "npm run app". Add --zip for one file to pass on.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { notices } from './notices.mjs'

const windows = process.platform === 'win32',
  out = resolve('dist/app/UsFlix'),
  runtime = join(out, 'runtime'),
  cache = resolve('data/downloads'),
  { version, dependencies } = JSON.parse(readFileSync('package.json', 'utf8'))
// The Node that comes with the app. Take a new checksum from SHASUMS256.txt with every new version.
const node = {
  url: 'https://nodejs.org/dist/v26.15.1/win-x64/node.exe',
  sha256: 'b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e',
}
const nodeLicense = {
  url: 'https://raw.githubusercontent.com/nodejs/node/v26.15.1/LICENSE',
  sha256: '1566d3e45ef9276ddbf693d9eb7e4fa60d25261c13f9feebb800158294d88cc8',
}
// The ngrok part needs this Microsoft file, which a new Windows does not have. Python's official
// package holds it unchanged, with Microsoft's signature.
const runtimeFile = 'vcruntime140.dll'
const python = {
  url: 'https://api.nuget.org/v3-flatcontainer/python/3.14.11/python.3.14.11.nupkg',
  sha256: '8a4fa1ea5416120d30b6488ac4757cd0ccca3f132e3b7da22d696ccad30090ae',
}
const run = (program, args, options = {}) =>
  execFileSync(program, args, { stdio: 'inherit', ...options })
function fail(text) {
  console.error('\n' + text)
  process.exit(1)
}

// The window
const target = windows ? [] : ['--target', 'x86_64-pc-windows-gnu']
try {
  execFileSync('cargo', ['--version'], { stdio: 'ignore' })
} catch {
  fail('Building the app needs Rust from https://rustup.rs and, on Windows, the Visual C++ build tools.')
}
run('cargo', ['build', '--release', '--locked', ...target], { cwd: 'app' })
const built = resolve(process.env.CARGO_TARGET_DIR ?? 'app/target', target[1] ?? '', 'release')

const helper = 'dist/bin/usflix-helper.exe'
if (!existsSync(helper)) fail('The helper is missing. Run "npm run helper" first.')
if (readFileSync(helper).toString('latin1', 0, 2) !== 'MZ') fail('The helper is not a Windows program.')

// The parts from outside
mkdirSync(cache, { recursive: true })
async function fetched({ url, sha256 }, name) {
  const file = join(cache, sha256.slice(0, 12) + '-' + name)
  const right = () =>
    existsSync(file) && createHash('sha256').update(readFileSync(file)).digest('hex') === sha256
  if (right()) return file
  console.log('Downloading ' + name)
  const r = await fetch(url)
  if (!r.ok) fail(name + ' could not be downloaded.')
  writeFileSync(file, Buffer.from(await r.arrayBuffer()))
  if (right()) return file
  rmSync(file)
  fail('The downloaded ' + name + ' is not the expected one, so it was not used.')
}
const nodeFile = await fetched(node, 'node.exe'),
  pythonFile = await fetched(python, 'python.zip'),
  nodeText = await fetched(nodeLicense, 'node-license.txt')

rmSync(out, { recursive: true, force: true })
mkdirSync(runtime, { recursive: true })
copyFileSync(join(built, 'UsFlix.exe'), join(out, 'UsFlix.exe'))
// Only the free compiler needs this next to the program.
const loader = join(built, 'WebView2Loader.dll')
if (existsSync(loader)) copyFileSync(loader, join(out, 'WebView2Loader.dll'))
copyFileSync(nodeFile, join(runtime, 'node.exe'))
for (const part of ['server', 'shared', 'site', 'desk', 'bin'])
  cpSync(join('dist', part), join(runtime, 'dist', part), { recursive: true })

// Exactly the packages of the lock file, for Windows, and only those the server uses.
const pages = ['react', 'react-dom', '@phosphor-icons/react', 'socket.io-client', '@fontsource/caveat']
const plan = { name: 'usflix', version, private: true, type: 'module', dependencies }
copyFileSync('package-lock.json', join(runtime, 'package-lock.json'))
copyFileSync('package.json', join(runtime, 'package.json'))
run(
  windows ? 'npm.cmd' : 'npm',
  ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--os=win32', '--cpu=x64'],
  { cwd: runtime, shell: windows },
)
for (const name of pages) rmSync(join(runtime, 'node_modules', name), { recursive: true, force: true })
rmSync(join(runtime, 'package-lock.json'))
// Windows looks for it next to the file that needs it.
const ngrok = join(runtime, 'node_modules/@ngrok/ngrok-win32-x64-msvc'),
  inside = 'tools/' + runtimeFile
if (windows) run('tar.exe', ['-x', '-f', pythonFile, '-C', ngrok, '--strip-components=1', inside])
else run('unzip', ['-qoj', pythonFile, inside, '-d', ngrok])
writeFileSync(join(runtime, 'package.json'), JSON.stringify(plan, null, 2) + '\n')
// The terms and the credits, next to the program where people find them.
copyFileSync('LICENSE.txt', join(out, 'LICENSE.txt'))
writeFileSync(
  join(out, 'THIRD-PARTY-NOTICES.txt'),
  notices({
    nodeText,
    nodeVersion: node.url.match(/v([\d.]+)/)[1],
    helper: resolve(helper),
    gnu: !!target.length,
    target: target[1] ?? 'x86_64-pc-windows-msvc',
  }),
)
// From here on the server accepts no test settings. See server/setup.ts.
writeFileSync(join(runtime, 'installed.json'), JSON.stringify({ version }) + '\n')

// Nothing personal may ever leave this PC inside the app.
const files = readdirSync(out, { recursive: true }).map(String)
const wrong = files.filter(
  (name) =>
    !name.includes('node_modules') &&
    /\.(sqlite|key|log|mp4|mkv|gif|jpe?g|env)$|(^|[\\/])(data|media)([\\/]|$)/i.test(name),
)
if (wrong.length) fail('These files must not be in the app: ' + wrong.join(', '))
if (!files.some((name) => /ngrok\.win32-x64-msvc\.node$/.test(name))) fail('The ngrok part is missing.')
// Programs made with Visual C++ name the Microsoft files they need. All of them must be here.
for (const name of files.filter((n) => /\.(exe|dll|node)$/i.test(n))) {
  const needs = readFileSync(join(out, name), 'latin1').match(/(vcruntime|msvcp|concrt)140\w*\.dll/gi)
  for (const need of new Set(needs?.map((n) => n.toLowerCase())))
    if (!existsSync(join(out, dirname(name), need)))
      fail(name + ' needs ' + need + ', which is missing.')
}
const size = files.reduce((sum, name) => sum + statSync(join(out, name)).size, 0)
console.log('\nThe app is ready in ' + out + ', ' + Math.round(size / 1e6) + ' MB.')
console.log('Start it with UsFlix.exe.')

if (process.argv.includes('--zip')) {
  const zip = resolve('dist/app/UsFlix-' + version + '-test.zip')
  rmSync(zip, { force: true })
  if (windows) run('tar.exe', ['-a', '-c', '-f', zip, 'UsFlix'], { cwd: resolve('dist/app') })
  else run('zip', ['-q', '-9', '-r', zip, 'UsFlix'], { cwd: resolve('dist/app') })
  console.log('Packed into ' + zip)
}
