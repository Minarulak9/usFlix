import { spawn } from 'node:child_process'
import { get, type Server } from 'node:http'
import { join } from 'node:path'

export const bind = (server: Server, port: number) =>
  new Promise<boolean>((done, fail) => {
    const refused = (err: NodeJS.ErrnoException) =>
      // Windows reports a port reserved by another program as EACCES.
      err.code === 'EADDRINUSE' || err.code === 'EACCES' ? done(false) : fail(err)
    server.once('error', refused)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', refused)
      done(true)
    })
  })
// Uses a plain request, because exiting right after fetch() can crash Node on Windows.
export const alreadyRunning = (desk: string) =>
  new Promise<boolean>((done) => {
    const req = get(desk + '/health', { agent: false, timeout: 2000 }, (res) => {
      let text = ''
      res.on('data', (part) => (text += part))
      res.on('error', () => done(false))
      res.on('end', () => done(text === '{"app":"usflix"}'))
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => done(false))
  })
const windows = () => process.env.SystemRoot || 'C:\\Windows'
// Shows a folder in File Explorer.
export function openFolder(path: string) {
  if (process.platform !== 'win32' || process.env.USFLIX_OPEN === '0') return
  spawn(join(windows(), 'explorer.exe'), [path], { stdio: 'ignore' }).on('error', () => {})
}
export function openBrowser(url: string) {
  if (process.platform !== 'win32' || process.env.USFLIX_OPEN === '0') return
  // The full path, because Windows would otherwise look in the current folder first.
  const program = join(windows(), 'System32', 'rundll32.exe')
  spawn(program, ['url.dll,FileProtocolHandler', url], {
    stdio: 'ignore',
    windowsHide: true,
  }).on('error', () => console.log('Open ' + url + ' in your browser.'))
}
