// Starts the Go helper and speaks its line protocol.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

export type Event = {
  ev: string
  peer?: string
  movie?: string
  state?: string
  kind?: string
  code?: string
  sent?: number
  setupMs?: number
  sha256?: string
  packets?: number
  route?: { local: string; remote: string; protocol: string; family: string; scope: string }
}
type Reply = { id: number; ok: boolean; code?: string; sdp?: string; bytes?: number }
export class HelperError extends Error {
  code: string
  constructor(code: string) {
    super('The helper answered: ' + code)
    this.code = code
  }
}

export function startHelper(path: string, onEvent: (e: Event) => void) {
  const child = spawn(path, [], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true })
  const waiting = new Map<number, { done: (r: Reply) => void; fail: (e: Error) => void }>()
  let last = 0,
    gone = false
  const exited = new Promise<number | null>((done) => {
    const finish = (code: number | null) => {
      gone = true
      for (const w of waiting.values()) w.fail(new HelperError('stopped'))
      waiting.clear()
      done(code)
    }
    child.once('error', () => finish(null))
    child.once('exit', finish)
  })
  // Writing to a helper that just ended reports the error here instead of crashing the server.
  child.stdin.on('error', () => {})
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line) as Event | Reply
    if ('ev' in message) return onEvent(message)
    const w = waiting.get(message.id)
    waiting.delete(message.id)
    if (message.ok) w?.done(message)
    else w?.fail(new HelperError(message.code ?? 'failed'))
  })
  function send(command: Record<string, unknown>) {
    return new Promise<Reply>((done, fail) => {
      if (gone) return fail(new HelperError('stopped'))
      const id = ++last
      waiting.set(id, { done, fail })
      child.stdin.write(JSON.stringify({ ...command, id }) + '\n')
    })
  }
  return {
    pid: child.pid,
    exited,
    share: async (movie: string, file: string) => (await send({ op: 'share', movie, path: file })).bytes!,
    unshare: (movie: string) => send({ op: 'unshare', movie }),
    answer: async (peer: string, kind: string, movie: string, sdp: string) =>
      (await send({ op: 'answer', peer, kind, movie, sdp })).sdp!,
    close: (peer: string) => send({ op: 'close', peer }),
    limit: (bytesPerSecond: number) => send({ op: 'limit', limit: bytesPerSecond }),
    // Closing its input is the only stop signal it needs.
    stop() {
      child.stdin.end()
      return exited
    },
  }
}
export type Helper = ReturnType<typeof startHelper>
