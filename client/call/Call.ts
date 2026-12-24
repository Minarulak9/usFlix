import { introduce, Refused } from '../download/introduce'
import { CAPACITY } from '../../shared/room'

export type Kind = 'audio' | 'video'
export type Side = 'user' | 'environment'
type Lane = {
  who: string
  audio: RTCRtpReceiver
  video: RTCRtpReceiver
  // Sound plays from here and not from the page, so redrawing never interrupts a voice.
  player: HTMLAudioElement
}
type Hooks = {
  changed(): void
  // The connection ended without anybody leaving.
  ended(why: 'lost' | 'off' | 'unreachable'): void
  // A device stopped by itself, for example because it was unplugged.
  stopped(kind: Kind): void
}
const wishes: Record<Kind, MediaTrackConstraints> = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20, max: 24 } },
}

// This device's place in the call, on a connection of its own. Joining turns nothing on: the
// microphone and the camera each wait for their own button.
export class Call {
  joined = false
  // The PC sends only voices for a while, because this connection loses too much.
  weak = false
  side: Side = 'user'
  readonly local: Partial<Record<Kind, MediaStreamTrack>> = {}
  private lanes: Lane[] = []
  private pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' })
  private channel = this.pc.createDataChannel('call')
  private senders = {} as Record<Kind, RTCRtpSender>
  private closed = false
  private hushed = false
  private timer = 0
  private levels = new Map<string, number>()
  private packets = new Map<string, number>()
  constructor(private on: Hooks) {
    // The PC matches its tracks in this order, so this device's own two come last.
    const add = (kind: Kind, direction: RTCRtpTransceiverDirection, init = {}) => {
      const t = this.pc.addTransceiver(kind, { direction, ...init })
      // Every phone knows VP8, and one codec keeps the offer small.
      const wanted = kind === 'audio' ? 'audio/opus' : 'video/VP8',
        codecs = RTCRtpReceiver.getCapabilities(kind)?.codecs.filter((c) => c.mimeType === wanted)
      if (codecs?.length) t.setCodecPreferences?.(codecs)
      return t
    }
    const others = Array.from({ length: CAPACITY - 1 }),
      audio = others.map(() => add('audio', 'recvonly').receiver),
      video = others.map(() => add('video', 'recvonly').receiver)
    this.senders.audio = add('audio', 'sendonly').sender
    this.senders.video = add('video', 'sendonly', {
      sendEncodings: [{ maxBitrate: 350000, maxFramerate: 20 }],
    }).sender
    this.lanes = audio.map((receiver, i) => {
      const player = new Audio()
      player.srcObject = new MediaStream([receiver.track])
      // Inside the tap that joined, which is what phones ask for.
      void player.play().catch(() => {})
      return { who: '', audio: receiver, video: video[i], player }
    })
    this.channel.onmessage = ({ data }) => {
      const note = JSON.parse(data) as { lanes: string[]; weak: boolean }
      this.lanes.forEach((l, i) => (l.who = note.lanes[i] ?? ''))
      this.weak = note.weak
      // The PC answers as soon as this device is really part of the call.
      if (!this.joined) {
        this.joined = true
        clearTimeout(this.timer)
      }
      this.on.changed()
    }
    this.pc.onconnectionstatechange = () => {
      const state = this.pc.connectionState
      if (state === 'failed') this.end(this.joined ? 'lost' : 'unreachable')
    }
    this.channel.onclose = () => this.end('lost')
  }
  async join() {
    this.timer = window.setTimeout(() => this.end('unreachable'), 25000)
    try {
      await introduce(this.pc, 'call/connect')
    } catch (err) {
      this.end(err instanceof Refused && err.code === 'off' ? 'off' : 'unreachable')
    }
  }
  // Asks for this one device, and only now. False when the call ended during the question.
  async turnOn(kind: Kind, side = this.side) {
    const media = await navigator.mediaDevices.getUserMedia(
      kind === 'audio' ? { audio: wishes.audio } : { video: { ...wishes.video, facingMode: side } },
    )
    const [track] = media.getTracks()
    if (this.closed) {
      track.stop()
      return false
    }
    this.local[kind]?.stop()
    this.local[kind] = track
    if (kind === 'video') this.side = side
    else track.enabled = !this.hushed
    track.onended = () => {
      if (this.local[kind] !== track) return
      this.turnOff(kind)
      this.on.stopped(kind)
    }
    await this.senders[kind].replaceTrack(track).catch(() => {})
    this.on.changed()
    return true
  }
  // Stops the device itself, so its light goes off.
  turnOff(kind: Kind) {
    this.local[kind]?.stop()
    delete this.local[kind]
    if (!this.closed) void this.senders[kind].replaceTrack(null).catch(() => {})
    this.on.changed()
  }
  // A voice message is being recorded, and the call must not hear it.
  hush(on: boolean) {
    this.hushed = on
    if (this.local.audio) this.local.audio.enabled = !on
  }
  showCameras(on: boolean) {
    if (this.channel.readyState === 'open') this.channel.send(JSON.stringify({ cameras: on }))
  }
  sound(volume: (who: string) => number) {
    for (const { player, who } of this.lanes) {
      const level = volume(who)
      player.volume = level
      // Phones that ignore the volume still know silence.
      player.muted = !level
    }
  }
  picture(who: string) {
    return this.lanes.find((l) => l.who === who)?.video.track
  }
  // Who can be heard right now. Speech has gaps, so a voice counts a moment longer.
  async speaking() {
    const stats = await this.pc.getStats(),
      now = performance.now()
    stats.forEach((s) => {
      if (s.type !== 'inbound-rtp' || s.kind !== 'audio' || !(s.audioLevel > 0.015)) return
      const who = this.lanes.find((l) => l.audio.track.id === s.trackIdentifier)?.who
      // The last level stays in the statistics after somebody stops sending.
      if (who && s.packetsReceived !== this.packets.get(who)) this.levels.set(who, now)
      if (who) this.packets.set(who, s.packetsReceived)
    })
    return this.lanes
      .map((l) => l.who)
      .filter((who) => who && now - (this.levels.get(who) ?? -Infinity) < 700)
  }
  private end(why: 'lost' | 'off' | 'unreachable') {
    if (this.closed) return
    this.leave()
    this.on.ended(why)
  }
  leave() {
    this.closed = true
    this.joined = false
    clearTimeout(this.timer)
    for (const track of Object.values(this.local)) track.stop()
    delete this.local.audio
    delete this.local.video
    for (const { player } of this.lanes) {
      player.pause()
      player.srcObject = null
    }
    this.pc.close()
  }
}
