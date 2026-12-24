// A practice call: the PC sends your own voice and picture back. It uses its own connection, and
// joining never turns anything on.
import { connect, routeOf } from './api.ts'

export type CallState = 'connecting' | 'joined' | 'unreachable' | 'left'
export class Call {
  state: CallState = 'connecting'
  route?: Awaited<ReturnType<typeof routeOf>>
  readonly returned = new MediaStream()
  private pc = new RTCPeerConnection({ iceServers: [] })
  private live: Partial<Record<'audio' | 'video', MediaStreamTrack>> = {}
  private changed: () => void
  constructor(changed: () => void) {
    this.changed = changed
    this.pc.ontrack = ({ track }) => {
      this.returned.addTrack(track)
      this.changed()
    }
    this.pc.onconnectionstatechange = async () => {
      const state = this.pc.connectionState
      if (state === 'connected') {
        this.route = await routeOf(this.pc)
        if (this.state === 'connecting') this.set('joined')
      } else if (state === 'failed') this.leave('unreachable')
    }
  }
  async join() {
    for (const kind of ['audio', 'video'] as const) {
      const lane = this.pc.addTransceiver(kind, { direction: 'sendrecv' })
      // Every phone supports VP8, and the PC then never has to convert anything.
      const codecs = RTCRtpReceiver.getCapabilities(kind)?.codecs.filter((c) => c.mimeType === 'video/VP8')
      if (kind === 'video' && codecs?.length) lane.setCodecPreferences?.(codecs)
    }
    const timer = setTimeout(() => this.state === 'connecting' && this.leave('unreachable'), 25000)
    try {
      await connect(this.pc, 'call')
    } catch {
      clearTimeout(timer)
      this.leave('unreachable')
    }
  }
  on = (kind: 'audio' | 'video') => !!this.live[kind]
  async turnOn(kind: 'audio' | 'video') {
    if (this.live[kind] || this.state !== 'joined') return
    const media = await navigator.mediaDevices.getUserMedia(
      kind === 'audio'
        ? { audio: { echoCancellation: true, noiseSuppression: true } }
        : { video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { max: 24 }, facingMode: 'user' } },
    )
    const [track] = media.getTracks()
    // Permission can arrive after the viewer already left.
    if (this.state !== 'joined' || this.live[kind]) return track.stop()
    this.live[kind] = track
    track.onended = () => void this.turnOff(kind)
    await this.sender(kind)?.replaceTrack(track)
    this.changed()
  }
  async turnOff(kind: 'audio' | 'video') {
    this.live[kind]?.stop()
    delete this.live[kind]
    if (this.state === 'joined') await this.sender(kind)?.replaceTrack(null)
    this.changed()
  }
  leave(state: CallState = 'left') {
    if (this.state === 'left' || this.state === 'unreachable') return
    for (const track of Object.values(this.live)) track.stop()
    this.live = {}
    this.pc.close()
    this.set(state)
  }
  async received() {
    const out = { audioPackets: 0, videoFrames: 0 }
    ;(await this.pc.getStats()).forEach((s: any) => {
      if (s.type !== 'inbound-rtp') return
      if (s.kind === 'audio') out.audioPackets = s.packetsReceived
      else out.videoFrames = s.framesDecoded ?? 0
    })
    return out
  }
  private sender = (kind: string) =>
    this.pc.getTransceivers().find((t) => t.receiver.track.kind === kind)?.sender
  private set(state: CallState) {
    this.state = state
    this.changed()
  }
}
