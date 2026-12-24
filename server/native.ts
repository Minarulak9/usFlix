// The parts that need Windows itself. The helper program does them in short separate runs.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { inside, stand as standIn } from './setup.ts'

export const helperPath = resolve(standIn('USFLIX_HELPER') ?? inside('dist/bin/usflix-helper.exe'))

export type PickProblem = 'unavailable' | 'busy' | 'failed'
const messages: Record<PickProblem, string> = {
  unavailable: 'The Windows file picker is not available on this PC.',
  busy: 'The Windows file picker is already open.',
  failed: 'The Windows file picker did not work. Try again.',
}
const problem = (code: PickProblem) => Object.assign(Error(messages[code]), { code })

export const hasHelper = () => existsSync(helperPath)
export const canPick = () => Boolean(standIn('USFLIX_PICK')) || hasHelper()

let open = false
// Asks for a movie in the Windows file dialog. The answer is null when it was cancelled.
export async function pickMovie(): Promise<{ path: string } | null> {
  if (open) throw problem('busy')
  open = true
  try {
    const file = standIn('USFLIX_PICK')
    return await (file ? stand(file) : ask())
  } finally {
    open = false
  }
}
// Tests name a file that holds the path to choose.
async function stand(file: string) {
  const path = await readFile(file, 'utf8').catch(() => {
    throw problem('unavailable')
  })
  return path.trim() ? { path: path.trim() } : null
}
function ask() {
  return new Promise<{ path: string } | null>((done, fail) => {
    // The dialog closes when its input does, so it never outlives this server.
    const child = spawn(helperPath, ['pick'], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    })
    let text = ''
    child.stdin.on('error', () => {})
    child.stdout.setEncoding('utf8').on('data', (part) => (text += part))
    child.on('error', () => fail(problem('unavailable')))
    child.on('close', () => {
      try {
        const answer = JSON.parse(text)
        if (answer.path) done({ path: answer.path })
        else if (answer.cancelled) done(null)
        else fail(problem(answer.error === 'unsupported' ? 'unavailable' : 'failed'))
      } catch {
        fail(problem('failed'))
      }
    })
  })
}

// Protects a small text so that only this Windows user can open it again. Both answer null when
// the helper is missing or refuses. The text travels through a pipe, never as an argument.
export const sealSync = (text: string) => run('seal', text)
export const unsealSync = (text: string) => run('unseal', text)
function run(command: 'seal' | 'unseal', input: string) {
  const child = spawnSync(helperPath, [command], {
    input,
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  })
  return child.status === 0 ? child.stdout : null
}
