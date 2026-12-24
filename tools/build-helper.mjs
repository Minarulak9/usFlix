// Builds the Windows helper for the app. Without Go, an earlier build stays in use.
import { mkdirSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { buildHelper, hasGo, tools } from './go.mjs'

const out = 'dist/bin/usflix-helper.exe'
const changed = (path) => statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0
// Folders count too, because their time changes when a file is removed.
const newest = () =>
  Math.max(...readdirSync('helper', { recursive: true }).map((name) => changed(join('helper', name))))

if (!hasGo()) console.log('The helper was not built, because Go was not found in ' + tools + '.')
else if (changed(out) <= newest()) {
  mkdirSync(dirname(out), { recursive: true })
  try {
    buildHelper(out)
    console.log('The helper is ready.')
  } catch {
    // Go has already printed the reason.
    process.exitCode = 1
  }
}
