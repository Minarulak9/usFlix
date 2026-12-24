// Builds both halves of the device lab together, so they always speak the same protocol.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const tools = process.env.USFLIX_TOOLS ?? join(homedir(), 'usflix-tools'),
  root = join(tools, 'go', 'go'),
  go = join(root, 'bin', 'go.exe')
if (!existsSync(go)) {
  console.error('Go was not found in ' + tools + '. Set USFLIX_TOOLS to the folder that holds it.')
  process.exit(1)
}
execFileSync(
  go,
  ['build', '-trimpath', '-ldflags=-s -w', '-o', resolve('data/lab/bin/usflix-helper.exe'), './cmd/usflix-helper'],
  {
    cwd: 'helper',
    stdio: 'inherit',
    env: {
      ...process.env,
      GOROOT: root,
      GOPATH: join(tools, 'gopath'),
      GOCACHE: join(tools, 'gocache'),
      GOTOOLCHAIN: 'local',
      CGO_ENABLED: '0',
    },
  },
)
const vite = resolve('node_modules/vite/bin/vite.js')
execFileSync(process.execPath, [vite, 'build', '--config', 'lab/vite.config.ts', '--logLevel', 'warn'], { stdio: 'inherit' })
console.log('The device lab is ready.')
