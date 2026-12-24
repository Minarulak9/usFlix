// Finds the portable Go toolchain and builds the UsFlix helper with it.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const tools = process.env.USFLIX_TOOLS ?? join(homedir(), 'usflix-tools')
const root = join(tools, 'go', 'go'),
  own = join(root, 'bin', 'go.exe'),
  portable = existsSync(own),
  // Without the portable toolchain, an installed Go does as well.
  go = portable ? own : 'go'
export const hasGo = () => portable || spawnSync('go', ['version']).status === 0

// Reads something from Go, for example which modules a program contains.
export const goSays = (...args) =>
  execFileSync(go, args, {
    cwd: 'helper',
    encoding: 'utf8',
    env: { ...process.env, ...(portable ? { GOROOT: root, GOPATH: join(tools, 'gopath') } : {}) },
  }).trim()

export function buildHelper(out) {
  execFileSync(
    go,
    ['build', '-trimpath', '-ldflags', '-s -w', '-o', resolve(out), './cmd/usflix-helper'],
    {
      cwd: 'helper',
      stdio: 'inherit',
      env: {
        ...process.env,
        ...(portable
          ? {
              GOROOT: root,
              GOPATH: join(tools, 'gopath'),
              GOCACHE: join(tools, 'gocache'),
              GOTOOLCHAIN: 'local',
            }
          : {}),
        // Also when the app is put together on another system.
        ...{ GOOS: 'windows', GOARCH: 'amd64' },
        CGO_ENABLED: '0',
      },
    },
  )
}
