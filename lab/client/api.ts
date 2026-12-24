import type { Answer, Kind, Movie, Result } from '../shared/api.ts'

const fromLink = location.hash.slice(1)
if (fromLink) {
  sessionStorage.setItem('lab', fromLink)
  history.replaceState(null, '', '/')
}
export const key = fromLink || sessionStorage.getItem('lab') || ''
export class ApiError extends Error {
  status: number
  constructor(status: number) {
    super('The PC answered ' + status)
    this.status = status
  }
}
async function call(path: string, body?: unknown) {
  const r = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'x-lab-key': key,
      'ngrok-skip-browser-warning': '1',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  if (!r.ok) throw new ApiError(r.status)
  return r
}
export const getMovie = async (): Promise<Movie> => (await call('movie')).json()
export const saveResult = (result: Result) => call('result', result)

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
// Sends one complete offer instead of a stream of addresses. With no outside servers there is
// nothing slow to wait for. The wait is short, because the browser can also reach the PC without
// having told its own addresses, and a busy computer may need seconds to list them.
export async function connect(pc: RTCPeerConnection, kind: Kind) {
  await pc.setLocalDescription()
  const gathered = new Promise<void>((done) => {
    const check = () => pc.iceGatheringState === 'complete' && done()
    pc.addEventListener('icegatheringstatechange', check)
    check()
  })
  await Promise.race([gathered, pause(1000)])
  const answer: Answer = await (await call('connect', { kind, sdp: pc.localDescription!.sdp })).json()
  await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp })
}
// How the two devices reached each other, without any address.
export async function routeOf(pc: RTCPeerConnection) {
  const stats = await pc.getStats()
  let pair: any
  stats.forEach((s: any) => {
    if (s.type === 'transport' && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId)
  })
  if (!pair) stats.forEach((s: any) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded' && (pair = s))
  const local: any = pair && stats.get(pair.localCandidateId),
    remote: any = pair && stats.get(pair.remoteCandidateId)
  return {
    local: local?.candidateType ?? 'unknown',
    remote: remote?.candidateType ?? 'unknown',
    protocol: local?.protocol ?? 'unknown',
    roundTripMs: Math.round((pair?.currentRoundTripTime ?? 0) * 1000),
  }
}
