import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { ArrowClockwise, Pause, Play, Trash, X } from '@phosphor-icons/react'
import type { Note } from '../shared/room'
import { Avatar } from './people'
import { time } from './Screen'

const LIMIT_S = 30,
  SHORTEST_MS = 500,
  CANCEL_PX = 90

// Normalize audio locally. Safari and Chrome can record different containers.
async function wav(blob: Blob) {
  const ac = new OfflineAudioContext(1, 1, 16000)
  const decoded = await ac.decodeAudioData(await blob.arrayBuffer())
  const samples = decoded.getChannelData(0).subarray(0, 16000 * LIMIT_S)
  const bytes = samples.length * 2
  const data = new DataView(new ArrayBuffer(44 + bytes))
  function ascii(i: number, str: string) {
    for (const c of str) data.setUint8(i++, c.charCodeAt(0))
  }
  function u32(i: number, v: number) {
    data.setUint32(i, v, true)
  }
  function u16(i: number, v: number) {
    data.setUint16(i, v, true)
  }
  ascii(0, 'RIFF')
  u32(4, 36 + bytes)
  ascii(8, 'WAVEfmt ')
  u32(16, 16)
  u16(20, 1)
  u16(22, 1)
  u32(24, 16000)
  u32(28, 32000)
  u16(32, 2)
  u16(34, 16)
  ascii(36, 'data')
  u32(40, bytes)
  samples.forEach((v, i) => data.setInt16(44 + 2 * i, Math.max(-1, Math.min(1, v)) * 32767, true))
  return new Blob([data.buffer], { type: 'audio/wav' })
}

// One audio element for the whole page, so two voice messages never talk over each other.
const audio = new Audio()
type Now = { id: string; playing: boolean; at: number; failed: boolean }
let now: Now = { id: '', playing: false, at: 0, failed: false }
let ticking = 0
const watchers = new Set<() => void>()
// The movie makes room for a voice message, then continues.
export const movie = { hold() {}, release() {} }
// The microphone that the call already uses. Phones can stop it when it is opened a second time.
let inCall: MediaStreamTrack | undefined
export const shareMicrophone = (track?: MediaStreamTrack) => (inCall = track)
function set(part: Partial<Now>) {
  now = { ...now, ...part }
  watchers.forEach((w) => w())
}
function stopped() {
  if (!now.playing || !audio.paused) return
  clearInterval(ticking)
  set({ playing: false, at: audio.ended ? 0 : audio.currentTime })
  movie.release()
}
audio.addEventListener('pause', stopped)
audio.addEventListener('ended', stopped)
export function quietVoice() {
  audio.pause()
  stopped()
}
// Must run directly inside a tap, or iPhones refuse to play sound.
function toggle(id: string) {
  if (now.id === id && now.playing) return quietVoice()
  if (now.id !== id || now.failed) audio.src = '/api/notes/' + id
  movie.hold()
  set({ id, playing: true, failed: false, at: now.id === id ? now.at : 0 })
  clearInterval(ticking)
  ticking = window.setInterval(() => set({ at: audio.currentTime }), 100)
  audio.play().catch(() => {
    // Switching to another message also ends up here. Only the current one has failed.
    if (now.id !== id || !audio.paused) return
    set({ failed: true })
    stopped()
  })
}
const useVoice = () =>
  useSyncExternalStore(
    (done) => {
      watchers.add(done)
      return () => watchers.delete(done)
    },
    () => now,
  )

export function VoiceNote({ note, mine }: { note: Note; mine: boolean }) {
  const voice = useVoice()
  const here = voice.id === note.id,
    playing = here && voice.playing,
    heard = here ? voice.at / note.seconds : 0
  return (
    <button
      className={'voiceNote ' + (playing ? 'speaking' : '')}
      aria-label={
        (playing ? 'Pause ' : 'Play ') + (mine ? 'your' : note.by.name + '’s') + ' voice message'
      }
      onClick={() => toggle(note.id)}
    >
      <span className="disc">{playing ? <Pause weight="fill" /> : <Play weight="fill" />}</span>
      <span className="wave" aria-hidden="true">
        {note.wave.map((v, i) => (
          <i
            key={i}
            className={heard > i / note.wave.length ? 'heard' : ''}
            style={{ height: 14 + v * 9.5 + '%' }}
          />
        ))}
      </span>
      <span className="length">
        {here && voice.failed ? 'Try again' : time(Math.ceil(note.seconds - (here ? voice.at : 0)))}
      </span>
    </button>
  )
}
// A new voice message over the movie. It leaves by itself and stays in the chat.
export function VoicePop({ note, heard, close }: { note: Note; heard: () => void; close: () => void }) {
  const voice = useVoice()
  const playing = voice.id === note.id && voice.playing
  const started = useRef(false)
  useEffect(() => {
    if (playing) {
      started.current = true
      heard()
      return
    }
    const timer = setTimeout(close, started.current ? 1800 : 15000)
    return () => clearTimeout(timer)
  }, [playing])
  return (
    <div className="voicePop" role="status" aria-label="New voice message">
      <Avatar by={note.by} />
      <VoiceNote note={note} mine={false} />
      <button
        className="dismiss"
        aria-label="Dismiss voice message"
        onClick={() => {
          if (playing) quietVoice()
          close()
        }}
      >
        <X weight="bold" />
      </button>
    </div>
  )
}

type Phase = 'idle' | 'opening' | 'recording' | 'sending' | 'failed'
// Phones ask for the microphone once. Until then a hold may be interrupted by that question.
let allowed = false

// Hold to record, let go to send, slide away to cancel.
export function HoldMic({
  className = '',
  disabled,
  active,
  children,
}: {
  className?: string
  disabled?: boolean
  active?: (on: boolean) => void
  children: ReactNode
}) {
  const [phase, show] = useState<Phase>('idle'),
    [tip, say] = useState(''),
    [away, slide] = useState(false),
    [elapsed, count] = useState(0)
  const step = useRef<Phase>('idle'),
    held = useRef(false),
    keep = useRef(false),
    short = useRef(false),
    from = useRef({ x: 0, y: 0 }),
    began = useRef(0),
    recorder = useRef<MediaRecorder | null>(null),
    unsent = useRef<Blob | null>(null),
    tips = useRef(0),
    live = useRef(true)
  function go(next: Phase, message = '') {
    if (!live.current) return
    step.current = next
    show(next)
    say(message)
    active?.(next === 'opening' || next === 'recording')
    clearTimeout(tips.current)
    if (next === 'idle' && message) tips.current = window.setTimeout(() => say(''), 2600)
  }
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      keep.current = false
      clearTimeout(tips.current)
      active?.(false)
      recorder.current?.stream.getTracks().forEach((t) => t.stop())
    }
  }, [])
  async function begin() {
    if (step.current !== 'idle') return
    held.current = true
    slide(false)
    count(0)
    quietVoice()
    go('opening')
    const asked = performance.now()
    let stream: MediaStream
    try {
      if (inCall?.readyState === 'live') {
        const copy = inCall.clone()
        copy.enabled = true
        stream = new MediaStream([copy])
      } else
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true },
        })
    } catch {
      return go('idle', 'Microphone unavailable. Allow it for this page in your browser settings.')
    }
    const release = () => stream.getTracks().forEach((t) => t.stop())
    const answered = !allowed && performance.now() - asked > 700
    allowed = true
    if (!live.current) return release()
    if (!held.current || answered) {
      release()
      return go('idle', 'Hold to talk, then let go to send')
    }
    const parts: Blob[] = []
    try {
      const r = (recorder.current = new MediaRecorder(stream))
      r.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data)
      }
      r.onstop = async () => {
        clearInterval(tick)
        release()
        recorder.current = null
        if (!live.current) return
        if (!keep.current) return go('idle', short.current ? 'Hold to talk, then let go to send' : '')
        go('sending')
        try {
          unsent.current = await wav(new Blob(parts, { type: r.mimeType }))
        } catch {
          return go('idle', 'Could not record that. Try again.')
        }
        void send()
      }
      r.start()
    } catch {
      release()
      return go('idle', 'This browser cannot record voice messages.')
    }
    began.current = performance.now()
    navigator.vibrate?.(15)
    go('recording')
    const tick = setInterval(() => {
      const seconds = (performance.now() - began.current) / 1000
      count(Math.floor(seconds))
      // At the limit it is sent, as if you had let go.
      if (seconds >= LIMIT_S) finish(true)
    }, 200)
  }
  function finish(send: boolean) {
    held.current = false
    if (recorder.current?.state !== 'recording') return
    short.current = send && performance.now() - began.current < SHORTEST_MS
    keep.current = send && !short.current
    recorder.current.stop()
  }
  async function send() {
    if (!unsent.current) return
    go('sending')
    try {
      const r = await fetch('/api/notes', { method: 'POST', body: unsent.current })
      if (!r.ok) throw Error()
      unsent.current = null
      go('idle', 'Sent')
    } catch {
      go('failed')
    }
  }
  const move = (e: PointerEvent) => {
    if (held.current)
      slide(Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > CANCEL_PX)
  }
  return (
    <>
      <button
        type="button"
        className={className + ' mic ' + (phase === 'recording' ? 'live' : '')}
        aria-label="Hold to talk"
        disabled={disabled && phase === 'idle'}
        // Keeps the keyboard and the page still while the finger rests here.
        onMouseDown={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button) return
          e.currentTarget.setPointerCapture(e.pointerId)
          from.current = { x: e.clientX, y: e.clientY }
          void begin()
        }}
        onPointerMove={move}
        onPointerUp={() => finish(!away)}
        onPointerCancel={() => finish(false)}
        onKeyDown={(e) => {
          if (e.key !== ' ' && e.key !== 'Enter') return
          e.preventDefault()
          if (!e.repeat) void begin()
        }}
        onKeyUp={(e) => {
          if (e.key === ' ' || e.key === 'Enter') finish(true)
        }}
        onClick={(e) => {
          // Screen readers can only tap: once to start and once to send.
          if (e.detail) return
          if (step.current === 'recording') finish(true)
          else void begin()
        }}
      >
        {children}
      </button>
      {(phase !== 'idle' || tip) && (
        <div className={'talk ' + phase + (away ? ' away' : '')} role="status">
          {phase === 'recording' ? (
            <>
              <i className="dot" />
              <b>{time(elapsed)}</b>
              <span className="bars" aria-hidden="true">
                {Array.from({ length: 7 }, (_, i) => (
                  <i key={i} style={{ animationDelay: -i * 0.17 + 's' }} />
                ))}
              </span>
              <span>{away ? 'Let go to cancel' : 'Slide away to cancel'}</span>
            </>
          ) : phase === 'failed' ? (
            <>
              <span>Not sent</span>
              <button type="button" onClick={send}>
                <ArrowClockwise />
                Retry
              </button>
              <button
                type="button"
                aria-label="Delete voice message"
                onClick={() => {
                  unsent.current = null
                  go('idle')
                }}
              >
                <Trash />
              </button>
            </>
          ) : (
            <span>
              {phase === 'opening' ? 'Getting ready…' : phase === 'sending' ? 'Sending…' : tip}
            </span>
          )}
        </div>
      )}
    </>
  )
}
