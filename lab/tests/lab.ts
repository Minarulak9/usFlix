import { spawn, type ChildProcess } from 'node:child_process'
import type { Page } from '@playwright/test'

const key = 'k'.repeat(48)
export const clip = (name: string) => 'data/lab/fixtures/' + name
export async function serve(port: number, movie: string, ...args: string[]) {
  const child: ChildProcess = spawn(process.execPath, ['lab/server.ts', movie, ...args], {
    env: { ...process.env, LAB_PORT: String(port), LAB_KEY: key, LAB_RESULTS: 'data/lab/test-output' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let log = ''
  await new Promise<void>((done, fail) => {
    child.stdout!.on('data', (part) => {
      log += part
      if (log.includes('On this PC')) done()
    })
    child.once('exit', () => fail(Error('The lab server stopped: ' + log)))
  })
  return {
    link: 'http://127.0.0.1:' + port + '/#' + key,
    child,
    log: () => log,
    stop: () =>
      new Promise<void>((done) => {
        if (child.exitCode !== null || child.signalCode) return done()
        child.once('exit', () => done())
        child.kill()
      }),
  }
}
export type Lab = Awaited<ReturnType<typeof serve>>
export const state = (p: Page) =>
  p.locator('.stage video').evaluate((v: HTMLVideoElement) => ({
    at: v.currentTime,
    paused: v.paused,
    duration: v.duration,
    frames: v.getVideoPlaybackQuality().totalVideoFrames,
    sound: (v as any).webkitAudioDecodedByteCount as number,
    blob: v.src,
  }))
export const step = (p: Page, name: RegExp) => p.locator('.step h2').getByRole('button', { name }).click()
