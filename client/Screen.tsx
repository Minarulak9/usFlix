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
  SpeakerHigh,
  SpeakerSlash,
  CheckCircle,
  X,
} from '@phosphor-icons/react'
import type { Role, Seat, Command, Emoji } from '../shared/room'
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
export function SeatRow({
  role,
  seat,
  you,
  different,
}: {
  role: Role
  seat?: Seat
  you: boolean
  different: boolean
}) {
  const ok = seat?.ready && seat.online && !different
  const label = !seat?.online
    ? seat?.file
      ? 'Reconnecting'
      : 'Waiting to join'
    : seat.checking
      ? 'Checking file'
      : seat.reselect
        ? 'Choose file again'
        : different
          ? 'Not the same file'
          : ok
            ? 'Ready'
            : seat.file
              ? 'Checking sound'
              : 'Choosing a file'
  return (
    <div className="row person">
      <div className={'avatar ' + role} aria-hidden="true" />
      <b>{you ? 'You' : 'Partner'}</b>
      <span className={ok ? 'ok' : ''}>
        {ok && <CheckCircle weight="fill" />}
        {label}
      </span>
    </div>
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
  together,
  online,
  elapsed,
  duration,
  full,
  setFull,
  locked,
  setLock,
  muted,
  mute,
  command,
  skip,
  talking,
  unreadChat,
  chat,
  plan,
  planAlert,
  react,
  reveal,
}: {
  playing: boolean
  together: boolean
  online: boolean
  elapsed: number
  duration: number
  full: boolean
  setFull: (v: boolean) => void
  locked: boolean
  setLock: (v: boolean) => void
  muted: boolean
  mute: () => void
  command: (name: Command['action'], pos?: number) => void
  skip: (seconds: number) => void
  talking: (on: boolean) => void
  unreadChat: boolean
  chat: () => void
  plan?: () => void
  planAlert: boolean
  react: (e: Emoji) => void
  reveal: () => void
}) {
  // Where a finger or a fresh seek has put the bar, until the movie arrives there.
  const [aim, show] = useState<number>()
  const [reacting, openReact] = useState(false)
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
        <Seek at={at} duration={duration} disabled={!together} show={show} seek={seek} />
        <span>{time(duration)}</span>
      </div>
      <div className="row keys">
        <button aria-label="Back 10 seconds" disabled={!together} onClick={() => skip(-10)}>
          <ArrowCounterClockwise />
          <em>10</em>
        </button>
        <button
          className="play"
          aria-label={playing ? 'Pause' : 'Play'}
          disabled={!online || (!playing && !together)}
          onClick={() => command(playing ? 'pause' : 'play')}
        >
          {playing ? <Pause weight="fill" /> : <Play weight="fill" />}
        </button>
        <button aria-label="Forward 10 seconds" disabled={!together} onClick={() => skip(10)}>
          <ArrowClockwise />
          <em>10</em>
        </button>
        <span className="grow" />
        <button aria-label={muted ? 'Unmute movie' : 'Mute movie'} onClick={mute}>
          {muted ? <SpeakerSlash /> : <SpeakerHigh />}
        </button>
        <button
          className="toggleChat"
          aria-label={unreadChat ? 'Open chat, new message' : 'Open chat'}
          onClick={chat}
        >
          <ChatCircle />
          {unreadChat && <i />}
        </button>
        {full && (
          <button
            className="toggleReact"
            aria-label="Reactions"
            aria-expanded={reacting}
            onClick={() => openReact(!reacting)}
          >
            <Smiley />
          </button>
        )}
        {full && plan && (
          <button className="toggleGift" aria-label="Surprises" onClick={plan}>
            <Gift />
            {planAlert && <i />}
          </button>
        )}
        <HoldMic className="voice" disabled={!online} active={talking}>
          <Microphone />
        </HoldMic>
        {full && (
          <button className="lock" aria-label="Lock controls" onClick={() => setLock(true)}>
            <LockSimple />
          </button>
        )}
        <button aria-label={full ? 'Exit cinema' : 'Enter cinema'} onClick={() => setFull(!full)}>
          {full ? <ArrowsIn /> : <ArrowsOut />}
        </button>
      </div>
      {full && reacting && <QuickEmoji react={react} disabled={!online} />}
      {full && (
        <button
          className="break"
          aria-label="Take a break"
          disabled={!online}
          onClick={() => command('break')}
        >
          <Coffee />
          Break
        </button>
      )}
    </div>
  )
}
