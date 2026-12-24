import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowsIn,
  ArrowsOut,
  Coffee,
  LockSimple,
  LockSimpleOpen,
  Pause,
  Play,
  Microphone,
  ChatCircle,
  Smiley,
  Gift,
  GearSix,
  SpeakerHigh,
  SpeakerSlash,
  X,
} from '@phosphor-icons/react'
import type { Command, Emoji } from '../shared/room'
import { QuickEmoji } from './Reactions'
import { HoldMic } from './Voice'

export const time = (n: number) =>
  [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n) % 60]
    .slice(n >= 3600 ? 0 : 1)
    .map((v) => String(v).padStart(2, '0'))
    .join(':')
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return
    let closed = false,
      lock: WakeLockSentinel | undefined
    async function request() {
      if (document.hidden || closed) return
      try {
        const handle = await navigator.wakeLock.request('screen')
        if (closed) await handle.release()
        else lock = handle
      } catch {
        /* The player also works when power saving disables wake lock. */
      }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => {
      closed = true
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [active])
}
// Every dialog opens, closes and starts with a title the same way.
export function Sheet({
  title,
  close,
  closeLabel,
  className,
  children,
}: {
  title: string
  close: () => void
  closeLabel: string
  className?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => box.current?.showModal(), [])
  return (
    <dialog ref={box} className={className} onCancel={close} aria-label={title}>
      <div className="sheetTop">
        <h2>{title}</h2>
        <button aria-label={closeLabel} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}
// The phone's own slider can report its last value after the finger has lifted, which left the
// bar and the clock stuck while the movie went on. This one follows the finger itself.
function Seek({
  at,
  duration,
  disabled,
  show,
  seek,
}: {
  at: number
  duration: number
  disabled: boolean
  show: (n?: number) => void
  seek: (n: number) => void
}) {
  const track = useRef<HTMLDivElement>(null),
    finger = useRef<number | null>(null),
    timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    if (disabled) {
      finger.current = null
      show(undefined)
    }
  }, [disabled])
  function point(e: { clientX: number; clientY: number }) {
    const r = track.current!.getBoundingClientRect()
    // In turned cinema view the bar runs down the screen.
    const part = r.height > r.width ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width
    return Math.max(0, Math.min(1, part)) * duration
  }
  function commit(n: number) {
    show(n)
    seek(n)
    // Long enough for the room to answer on a slow connection.
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => show(undefined), 900)
  }
  const percent = Math.min(100, (100 * at) / (duration || 1)) + '%'
  return (
    <div
      className={'seek ' + (disabled ? 'off' : '')}
      onPointerDown={(e) => {
        if (disabled || e.button || finger.current !== null) return
        e.currentTarget.setPointerCapture(e.pointerId)
        finger.current = e.pointerId
        clearTimeout(timer.current)
        show(point(e))
      }}
      onPointerMove={(e) => {
        if (finger.current === e.pointerId) show(point(e))
      }}
      onPointerUp={(e) => {
        if (finger.current !== e.pointerId) return
        finger.current = null
        commit(point(e))
      }}
      onPointerCancel={(e) => {
        if (finger.current !== e.pointerId) return
        finger.current = null
        show(undefined)
      }}
    >
      <div className="track" ref={track}>
        <div className="fill" style={{ width: percent }} />
        <div className="knob" style={{ left: percent }} />
      </div>
      {/* For keyboards and screen readers. Touches never reach it. */}
      <input
        type="range"
        aria-label="Movie position"
        aria-valuetext={time(at)}
        disabled={disabled}
        min={0}
        max={duration}
        step={1}
        value={at}
        onChange={(e) => {
          const n = +e.target.value
          show(n)
          clearTimeout(timer.current)
          timer.current = window.setTimeout(() => commit(n), 400)
        }}
      />
    </div>
  )
}
// Real full screen turned sideways, where the browser allows it. iPhones do not, so the
// caller turns the page itself. Must run directly inside a tap.
export async function fillScreen(sideways: boolean) {
  const root = document.documentElement
  const lock = (screen.orientation as { lock?: (to: string) => Promise<void> } | undefined)?.lock
  try {
    if (!document.fullscreenElement) await root.requestFullscreen({ navigationUI: 'hide' })
    if (sideways) await lock!.call(screen.orientation, 'landscape')
    return true
  } catch {
    return false
  }
}
export const canTurnScreen = () =>
  !!document.documentElement.requestFullscreen &&
  !!screen.orientation &&
  'lock' in screen.orientation &&
  matchMedia('(pointer: coarse)').matches
export function Controls({
  playing,
  can,
  online,
  elapsed,
  duration,
  full,
  setFull,
  locked,
  setLock,
  muted,
  mute,
  volume,
  setVolume,
  options,
  command,
  skip,
  talking,
  unreadChat,
  chat,
  plan,
  planAlert,
  react,
  reveal,
  remote,
}: {
  playing: boolean
  // Whether this person may move the movie for everyone, right now.
  can: boolean
  online: boolean
  elapsed: number
  duration: number
  full: boolean
  setFull: (v: boolean) => void
  locked: boolean
  setLock: (v: boolean) => void
  muted: boolean
  mute: () => void
  // Missing where the device keeps its volume to itself, or there is no sound here.
  volume?: number
  setVolume: (v: number) => void
  options: () => void
  command: (name: Command['action'], pos?: number) => void
  skip: (seconds: number) => void
  // Missing while voice messages are off.
  talking?: (on: boolean) => void
  unreadChat: boolean
  chat: () => void
  plan?: () => void
  planAlert: boolean
  react: (e: Emoji) => void
  reveal: () => void
  remote: boolean
}) {
  // Where a finger or a fresh seek has put the bar, until the movie arrives there.
  const [aim, show] = useState<number>()
  const [reacting, openReact] = useState(false),
    [left, showLeft] = useState(false)
  const at = aim ?? elapsed
  function seek(n: number) {
    command('seek', n)
    reveal()
  }
  if (locked)
    return (
      <button
        className="unlock"
        aria-label="Unlock controls"
        onClick={() => {
          setLock(false)
          reveal()
        }}
      >
        <LockSimpleOpen />
        Unlock
      </button>
    )
  return (
    <div className="controls" onPointerDown={reveal} onKeyDown={reveal}>
      <div className="progress row">
        <span>{time(at)}</span>
        <Seek at={at} duration={duration} disabled={!can} show={show} seek={seek} />
        <button
          className="left"
          aria-label={left ? 'Show the length' : 'Show the time left'}
          onClick={() => showLeft(!left)}
        >
          {left ? '−' + time(Math.max(0, duration - at)) : time(duration)}
        </button>
      </div>
      <div className="row keys">
        <button aria-label="Back 10 seconds" disabled={!can} onClick={() => skip(-10)}>
          <ArrowCounterClockwise weight="bold" />
          <em>10</em>
        </button>
        <button
          className="play"
          aria-label={playing ? 'Pause' : 'Play'}
          disabled={!online || !can}
          onClick={() => command(playing ? 'pause' : 'play')}
        >
          {playing ? <Pause weight="fill" /> : <Play weight="fill" />}
        </button>
        <button aria-label="Forward 10 seconds" disabled={!can} onClick={() => skip(10)}>
          <ArrowClockwise weight="bold" />
          <em>10</em>
        </button>
        <span className="grow" />
        <div className="tools">
          {!remote && (
            <button aria-label={muted ? 'Unmute movie' : 'Mute movie'} onClick={mute}>
              {muted ? <SpeakerSlash weight="bold" /> : <SpeakerHigh weight="bold" />}
            </button>
          )}
          {!remote && volume !== undefined && (
            <input
              className="volume"
              type="range"
              aria-label="Volume"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => setVolume(+e.target.value)}
            />
          )}
          <button
            className="toggleChat"
            aria-label={unreadChat ? 'Open chat, new message' : 'Open chat'}
            onClick={chat}
          >
            <ChatCircle weight="bold" />
            {unreadChat && <i />}
          </button>
          {full && (
            <button
              className="toggleReact"
              aria-label="Reactions"
              aria-expanded={reacting}
              onClick={() => openReact(!reacting)}
            >
              <Smiley weight="bold" />
            </button>
          )}
          {full && plan && (
            <button className="toggleGift" aria-label="Surprises" onClick={plan}>
              <Gift weight="bold" />
              {planAlert && <i />}
            </button>
          )}
          {talking && (
            <HoldMic className="voice" disabled={!online} active={talking}>
              <Microphone weight="bold" />
            </HoldMic>
          )}
          {full && (
            <button className="lock" aria-label="Lock controls" onClick={() => setLock(true)}>
              <LockSimple weight="bold" />
            </button>
          )}
          {!remote && (
            <button aria-label={full ? 'Exit cinema' : 'Enter cinema'} onClick={() => setFull(!full)}>
              {full ? <ArrowsIn weight="bold" /> : <ArrowsOut weight="bold" />}
            </button>
          )}
        </div>
      </div>
      {full && reacting && <QuickEmoji react={react} disabled={!online} />}
      {full && (
        <div className="extras">
          <button aria-label="Take a break" disabled={!can} onClick={() => command('break')}>
            <Coffee weight="bold" />
            Break
          </button>
          <button aria-label="Options" onClick={options}>
            <GearSix weight="bold" />
          </button>
        </div>
      )}
    </div>
  )
}
