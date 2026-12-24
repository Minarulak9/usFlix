// Collects the runtime files, runs them as a new PC would, and builds the setup prototype.
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { drawButtons } from './buttons.ts'

const tools = process.env.USFLIX_TOOLS ?? join(homedir(), 'usflix-tools'),
  out = resolve('data/lab/package'),
  // The setup compiler reads only plain names, so the unusual ones are used for the target.
  app = join(out, 'app')
rmSync(app, { recursive: true, force: true })
mkdirSync(join(app, 'node_modules/@ngrok'), { recursive: true })
cpSync(join(tools, 'node/node.exe'), join(app, 'node.exe'))
cpSync('data/lab/bin/usflix-helper.exe', join(app, 'usflix-helper.exe'))
cpSync('lab/package/smoke.mjs', join(app, 'smoke.mjs'))
for (const name of ['ngrok', 'ngrok-win32-x64-msvc'])
  cpSync('node_modules/@ngrok/' + name, join(app, 'node_modules/@ngrok', name), { recursive: true })

export function smoke(folder: string) {
  const windows = process.env.SystemRoot!
  // No PATH to a developer's Node, no profile settings.
  const env = { SystemRoot: windows, PATH: windows + '\\System32', TEMP: out }
  const r = spawnSync(join(folder, 'node.exe'), [join(folder, 'smoke.mjs')], { env, cwd: out, encoding: 'utf8', timeout: 30000 })
  if (r.status !== 0) throw Error('The packaged runtime failed: ' + r.stdout + r.stderr)
  return JSON.parse(r.stdout)
}
console.log('folder ', smoke(app))

// Windows setup programs can show only plain bitmaps, so the artwork is cut and shaded here.
const crop = (n: number, x: number, y: number) =>
  execFileSync(join(tools, 'ffmpeg/ffmpeg.exe'), [
    '-v', 'error', '-y', '-i', 'design/installer-preview/UsFlix-Installer-Artwork.png',
    // A small inward crop keeps the neighboring scenes out.
    '-vf', `crop=615:615:${x + 6}:${y + 6},scale=1190:1190:flags=lanczos,crop=1070:1188`,
    '-pix_fmt', 'bgr24', join(out, `art${n}.bmp`),
  ])
crop(1, 0, 0)
crop(2, 627, 0)
crop(3, 0, 627)
crop(4, 627, 627)
await drawButtons(out, join(tools, 'ffmpeg/ffmpeg.exe'))
execFileSync(
  join(tools, 'nsis/nsis-3.13/makensis.exe'),
  // Strong compression takes about a minute, so it is used only when the size matters.
  ['/V2', ...(process.argv.includes('--small') ? ['/DSMALL'] : []), '/INPUTCHARSET', 'UTF8', '/DAPP=' + app, '/DOUT=' + out, 'lab\\package\\setup.nsi'],
  { stdio: 'inherit' },
)
const setup = join(out, 'UsFlix-Setup-prototype.exe'),
  target = join(out, 'UsFlix ❤ тест')
rmSync(target, { recursive: true, force: true })
const began = Date.now()
// /D must be last and without quotes, even when the path has spaces.
spawnSync(setup, ['/S', '/D=' + target], { windowsVerbatimArguments: true, timeout: 120000 })
console.log('setup  ', Math.round(statSync(setup).size / 1e6) + ' MB, installed in ' + (Date.now() - began) / 1000 + ' s')
console.log('installed', smoke(target))
const uninstall = join(target, 'Uninstall.exe')
spawnSync(uninstall, ['/S', '_?=' + target], { windowsVerbatimArguments: true, timeout: 60000 })
console.log('left behind after uninstall:', readdirSync(target))
