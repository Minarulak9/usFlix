// Finds the portable Go toolchain and builds the UsFlix helper with it.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const tools = process.env.USFLIX_TOOLS ?? join(homedir(), 'usflix-tools')
const root = join(tools, 'go', 'go'),
  go = join(root, 'bin', 'go.exe')
export const hasGo = () => existsSync(go)

export function buildHelper(out) {
  execFileSync(
    go,
    ['build', '-trimpath', '-ldflags', '-s -w', '-o', resolve(out), './cmd/usflix-helper'],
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
}
