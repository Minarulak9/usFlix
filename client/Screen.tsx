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
  unread,
  voice,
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
  unread: boolean
  voice: () => void
  unreadChat: boolean
  chat: () => void
  plan?: () => void
  planAlert: boolean
  react: (e: Emoji) => void
  reveal: () => void
}) {
  const [scrub, drag] = useState<number>()
  const [reacting, openReact] = useState(false)
  const at = scrub ?? elapsed
  function seek(n: number) {
    command('seek', n)
    drag(undefined)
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
        <input
          type="range"
          aria-label="Movie position"
          aria-valuetext={time(at)}
          disabled={!together}
          min={0}
          max={duration}
          step={0.1}
          value={at}
          style={{
            background:
              'linear-gradient(to right,var(--rose) ' +
              Math.min(100, (100 * at) / (duration || 1)) +
              '%,#ffffff50 0) center / 100% 4px no-repeat',
          }}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onChange={(e) => {
            drag(+e.target.value)
            reveal()
          }}
          onPointerCancel={() => drag(undefined)}
          onPointerUp={(e) => seek(+e.currentTarget.value)}
          onKeyUp={(e) => {
            if (scrub !== undefined) seek(+e.currentTarget.value)
          }}
          onBlur={() => drag(undefined)}
        />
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
        <button className="voice" aria-label="Voice notes" onClick={voice}>
          <Microphone />
          {unread && <i />}
        </button>
        {full && (
          <button className="lock" aria-label="Lock controls" onClick={() => setLock(true)}>
            <LockSimple />
          </button>
        )}
        <button
          aria-label={full ? 'Exit cinema' : 'Enter cinema'}
          onClick={() => {
            setFull(!full)
            reveal()
          }}
        >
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
