// Stands in for the ngrok SDK, so rehearsals never open a public address.
// The words inside the test key choose what goes wrong.
import { appendFileSync, existsSync } from 'node:fs'

const file = process.env.FAKE_NGROK_LOG
const log = (line) => appendFileSync(file, line + '\n')
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
// Like the real SDK, one session is kept with its first key and first callback until disconnect().
let session, online

export async function forward({ addr, authtoken, onStatusChange }) {
  log('forward ' + addr)
  if (!session) {
    await pause(authtoken.includes('slow') ? 1500 : 500)
    if (authtoken.includes('offline'))
      throw Error('failed to connect session: failed to establish tcp connection')
    if (authtoken.includes('revoked'))
      throw Object.assign(Error('Your authtoken: ' + authtoken + ' error_code: ERR_NGROK_107'), {
        errorCode: 'ERR_NGROK_107',
      })
    session = { key: authtoken, onStatusChange }
    // Sent before the address exists.
    onStatusChange('connected')
  }
  if (online || session.key.includes('taken'))
    throw Object.assign(Error('already online'), { errorCode: 'ERR_NGROK_334' })
  online = true
  log('open')
  return {
    url: () => 'https://movie-night-test.ngrok-free.app',
    async close() {
      online = false
      log('close')
    },
  }
}
export async function disconnect() {
  session = undefined
  log('disconnect')
}
// A file next to the log plays a lost network.
let lost = false
setInterval(() => {
  if (existsSync(file + '.lost') === lost) return
  lost = !lost
  session?.onStatusChange(lost ? 'closed' : 'connected')
}, 50).unref()
