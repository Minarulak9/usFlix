// Builds the setup program from dist/app/UsFlix. Run it with "npm run setup", after "npm run app".
// It needs NSIS, and a C compiler for 32-bit Windows programs. Add --fast for a quick, large one.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { draw } from '../installer/draw.mjs'

const app = resolve('dist/app/UsFlix'),
  pictures = resolve('dist/setup'),
  { version } = JSON.parse(readFileSync('package.json', 'utf8')),
  name = `UsFlix-${version}-Setup.exe`,
  out = resolve('dist/app', name),
  fast = process.argv.includes('--fast')
if (!existsSync(join(app, 'UsFlix.exe'))) throw Error('Run "npm run app" first.')
if (readFileSync('LICENSE.txt', 'utf8') !== readFileSync(join(app, 'LICENSE.txt'), 'utf8'))
  throw Error('LICENSE.txt has changed. Run "npm run app" again.')
if (JSON.parse(readFileSync(join(app, 'runtime/installed.json'), 'utf8')).version !== version)
  throw Error('The app is another version. Run "npm run app" again.')
// A person who accepted these terms is asked again only when this number changes.
const terms = readFileSync('LICENSE.txt', 'utf8').match(/License terms, version (\d+)/)?.[1]
if (!terms) throw Error('LICENSE.txt does not say its version.')

rmSync(pictures, { recursive: true, force: true })
mkdirSync(pictures, { recursive: true })
await draw(pictures)
const libraries = ['ole32', 'oleaut32', 'msimg32', 'uuid', 'gdi32', 'comctl32'].map((l) => '-l' + l)
execFileSync(
  process.env.USFLIX_CC ?? 'i686-w64-mingw32-gcc',
  ['-Wall', '-Wextra', '-Os', '-s', '-shared', '-static', '-o', join(pictures, 'pictures.dll')].concat(
    'installer/pictures.c',
    libraries,
  ),
  { stdio: 'inherit' },
)
const packages = join(app, 'runtime/node_modules')
writeFileSync(
  join(pictures, 'packages.nsh'),
  readdirSync(packages)
    // Removing the packages of the pages leaves an empty folder, which NSIS does not take.
    .filter(
      (name) =>
        !statSync(join(packages, name)).isDirectory() || readdirSync(join(packages, name)).length,
    )
    .map(
      (name) =>
        `File ${statSync(join(packages, name)).isDirectory() ? '/r ' : ''}"${join(packages, name)}"\n`,
    )
    .join('!insertmacro Stop Stopped\n'),
)
const bytes = readdirSync(app, { recursive: true }).reduce((n, f) => n + statSync(join(app, f)).size, 0)
execFileSync(
  process.env.USFLIX_NSIS ?? 'makensis',
  [
    '-V2',
    '-WX',
    '-INPUTCHARSET',
    'UTF8',
    ...(fast ? ['-DFAST'] : []),
    '-DROOT=' + resolve('.'),
    '-DAPP=' + app,
    '-DPICTURES=' + pictures,
    '-DOUT=' + out,
    '-DVERSION=' + version,
    '-DTERMS=' + terms,
    '-DKILOBYTES=' + Math.round(bytes / 1024),
    '-DNEEDED=' + Math.ceil((bytes / 1048576) * 1.3),
    resolve('installer/setup.nsi'),
  ],
  { stdio: 'inherit' },
)
const sum = createHash('sha256').update(readFileSync(out)).digest('hex')
writeFileSync(out + '.sha256', `${sum}  ${name}\n`)
console.log(`${out}, ${Math.round(statSync(out).size / 1e6)} MB\nSHA-256 ${sum}`)
