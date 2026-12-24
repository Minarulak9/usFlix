import type { Turn } from '../../shared/room'

export class Refused extends Error {
  constructor(public code: string) {
    super(code)
  }
}
async function ask<T>(path: string, body: object): Promise<T> {
  const r = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
  if (r.ok) return r.json()
  throw new Refused(r.status === 401 ? 'out' : ((await r.json().catch(() => null))?.error ?? 'failed'))
}
// Zero means this device may start now.
export const myTurn = async () => ((await ask<Turn>('movie/turn', {})) as { place: number }).place

// Sends one complete offer instead of a stream of addresses. With no outside servers there is
// nothing slow to wait for. The wait is short, because the browser can also reach the PC without
// having told its own addresses, and a busy computer may need seconds to list them.
export async function introduce(pc: RTCPeerConnection, path: string, more: object = {}) {
  await pc.setLocalDescription()
  const gathered = new Promise<void>((done) => {
    const check = () => pc.iceGatheringState === 'complete' && done()
    pc.addEventListener('icegatheringstatechange', check)
    check()
  })
  await Promise.race([gathered, new Promise((done) => setTimeout(done, 1000))])
  const { sdp } = await ask<{ sdp: string }>(path, { ...more, sdp: pc.localDescription!.sdp })
  await pc.setRemoteDescription({ type: 'answer', sdp })
}
