import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { get as plain } from 'node:http'
import { get as secure } from 'node:https'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
// The lab also runs this file directly in Node, which needs the real file name.
import { sealSync, unsealSync } from './native.ts'
import { stand } from './setup.ts'

const file = process.env.USFLIX_KEY_FILE || 'data/ngrok.key',
  SEALED = 'dpapi:'
export const looksLikeKey = (text: string) => /^[A-Za-z0-9_-]{20,200}$/.test(text)
export function readKey() {
  try {
    const text = readFileSync(file, 'utf8').trim()
    // A key that does not open stays where it is. It may belong to another Windows user.
    const key = text.startsWith(SEALED) ? unsealSync(text.slice(SEALED.length)) : text
    if (!key || !looksLikeKey(key)) return ''
    if (key === text) protectOld(key)
    return key
  } catch {
    return ''
  }
}
// The key of an older UsFlix folder, which stays exactly as it is.
export function readOldKey(path: string) {
  try {
    const text = readFileSync(path, 'utf8').trim()
    const key = text.startsWith(SEALED) ? unsealSync(text.slice(SEALED.length)) : text
    return key && looksLikeKey(key) ? key : ''
  } catch {
    return ''
  }
}
export function saveKey(text: string) {
  if (!text) return rmSync(file, { force: true })
  mkdirSync(dirname(file), { recursive: true })
  replace(protect(text) ?? text)
}
// Earlier versions kept the key as plain text. If it cannot be protected, it still works as it is.
function protectOld(key: string) {
  try {
    const text = protect(key)
    if (text) replace(text)
  } catch {}
}
// The key is used only in a form that has just been opened again.
function protect(key: string) {
  const sealed = sealSync(key)
  return sealed && unsealSync(sealed) === key ? SEALED + sealed : null
}
// Written beside the old file and then swapped, so a crash leaves one of the two complete.
function replace(text: string) {
  const next = file + '.' + process.pid + '.tmp'
  try {
    writeFileSync(next, text, { mode: 0o600, flush: true })
    renameSync(next, file)
  } catch (err) {
    rmSync(next, { force: true })
    throw err
  }
}

type Listener = { url(): string | null; close(): Promise<void> }
type Sdk = {
  forward(config: {
    addr: string
    authtoken: string
    onStatusChange: (status: string) => void
  }): Promise<Listener>
  disconnect(): Promise<void>
}
const load = async (): Promise<Sdk> => {
  const other = stand('USFLIX_NGROK')
  return other ? import(pathToFileURL(resolve(other)).href) : import('@ngrok/ngrok')
}
// The SDK keeps one hidden session per process and would reuse it with its old key, so each
// address waits until the one before it is completely closed.
let closing = Promise.resolve()
export function openAddress(addr: string, authtoken: string, dropped: () => void) {
  const before = closing
  let sdk: Sdk | undefined,
    listener: Listener | undefined,
    closed = false
  const url = (async () => {
    await before
    if (closed) throw Error('Closed')
    sdk = await load().catch(() => {
      throw Object.assign(Error('Not loaded'), { errorCode: 'LOAD' })
    })
    listener = await sdk.forward({
      addr,
      authtoken,
      // "connected" only means the network is back, not the address. Callers check for that.
      onStatusChange: (status) => {
        if (status === 'closed' && !closed) dropped()
      },
    })
    return new URL(listener.url()!).origin
  })()
  return {
    url,
    close() {
      if (closed) return
      closed = true
      // An address that arrives late is closed too. Both steps are needed: the first forgets the
      // listener even when offline, and only then can the second stop the SDK from reconnecting.
      closing = url
        .then(
          () => {},
          () => {},
        )
        .then(() => listener?.close())
        .catch(() => {})
        .then(() => sdk?.disconnect())
        .catch(() => {})
    },
  }
}

export const LIMIT =
  'Your free ngrok allowance for this month is used up. It starts again on the first day of next month.'
export const OFFLINE = 'Could not reach ngrok. Check the internet on this PC, then open the room again.'
// Never show or log the original message. ngrok can repeat the key in it.
export function explain(err: any) {
  if (err?.errorCode === 'LOAD')
    return 'The ngrok part of UsFlix could not start on this PC. Close UsFlix and start it again.'
  const code = String(err?.errorCode ?? '').match(/^ERR_NGROK_(\d+)$/)?.[1]
  if (/^(105|106|107|4018)$/.test(code ?? ''))
    return 'ngrok did not accept your key. Copy it again from the ngrok website and save it here.'
  if (code === '334' || code === '108')
    return 'Your ngrok address is already in use. Close UsFlix or ngrok on your other PC, wait a minute, then open the room again.'
  if (code === '725' || code === '727') return LIMIT
  if (
    !code &&
    /tcp connection|tls handshake|transport error|rpc (request|response)/i.test(String(err?.message))
  )
    return OFFLINE
  return (
    'ngrok could not open your address. Wait a minute, then open the room again.' +
    (code ? ' (ngrok error ' + code + ')' : '')
  )
}

// Goes out to the internet and back in through the address, as a phone would.
// Uses a plain request, because exiting during fetch() can crash Node on Windows.
export function visit(url: string, proof: string) {
  const target = new URL('/api/up', stand('USFLIX_CHECK') ?? url)
  return new Promise<'works' | 'limit' | 'dead'>((done) => {
    const req = (target.protocol === 'http:' ? plain : secure)(
      target,
      {
        agent: false,
        timeout: 6000,
        headers: { host: new URL(url).host, 'ngrok-skip-browser-warning': '1' },
      },
      (res) => {
        // At the monthly limit ngrok still opens the address, then refuses every visitor.
        let text = String(res.headers['ngrok-error-code'] ?? '')
        res.on('data', (part) => {
          text += part
          if (text.length > 50000) req.destroy()
        })
        res.on('end', () =>
          done(
            res.statusCode === 200 && text === proof
              ? 'works'
              : /ERR_NGROK_72[57](?!\d)/.test(text)
                ? 'limit'
                : 'dead',
          ),
        )
      },
    )
    req.on('timeout', () => req.destroy())
    req.on('error', () => done('dead'))
    req.on('close', () => done('dead'))
  })
}
