import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Play,
  Pause,
  FileVideo,
  CheckCircle,
  Microphone,
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowsOut,
  ArrowsIn,
  SpeakerHigh,
} from '@phosphor-icons/react'
import { other, ready, matches, type Note, type Role, type State } from '../shared/room'
import { Player, inspect } from './player'
import { Voice } from './Voice'
import './style.css'

const invite = location.hash.slice(1)
const time = (n: number) =>
  [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n) % 60]
    .slice(n >= 3600 ? 0 : 1)
    .map((x) => String(x).padStart(2, '0'))
    .join(':')
function Brand() {
  return (
    <div className="brand row">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
        <path d="M16 28 4 16C-4 6 9 -1 16 7 23 -1 36 6 28 16Z" />
        <path strokeLinejoin="round" d="M14 11 21 15 14 19Z" strokeWidth="1.8" />
      </svg>
      UsFlix
    </div>
  )
}
function App() {
  const [role, setRole] = useState<Role>(),
    [error, fail] = useState(''),
    [busy, setBusy] = useState(!invite)
  useEffect(() => {
    if (!invite)
      fetch('/api/me')
        .then((r) => r.json())
        .then((d) => setRole(d.role))
        .catch(() => fail('Could not reach the room.'))
        .finally(() => setBusy(false))
  }, [])
  async function join() {
    setBusy(true)
    try {
      const r = await fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invite }),
      })
      if (!r.ok) throw Error()
      history.replaceState(null, '', '/')
      setRole((await r.json()).role)
    } catch {
      fail('This link is used or expired. Ask for a fresh invitation.')
    } finally {
      setBusy(false)
    }
  }
  return role ? (
    <Cinema role={role} />
  ) : (
    <main>
      <section className="card">
        <div className="art">
          <Brand />
        </div>
        <div className="content">
          <small>PRIVATE CINEMA</small>
          <h1>
            Movie night
            <br />
            for two
          </h1>
          <p className="sub">
            {error ||
              (invite
                ? 'Choose your downloaded movie after joining. It stays on your phone.'
                : busy
                  ? 'Checking invitation…'
                  : 'Open the invitation from the host to join.')}
          </p>
          {invite && !error && (
            <button className="main" disabled={busy} onClick={join}>
              <Play weight="fill" />
              {busy ? 'Joining…' : 'Join room'}
            </button>
          )}
        </div>
      </section>
    </main>
  )
}
function Cinema({ role }: { role: Role }) {
  const video = useRef<HTMLVideoElement>(null),
    controller = useRef<Player | null>(null),
    input = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<State>(),
    [name, title] = useState(''),
    [error, notify] = useState('')
  const [online, setOnline] = useState(false),
    [notes, setNotes] = useState<Note[]>([])
  const [open, voice] = useState(false),
    [seen, mark] = useState(''),
    [expanded, expand] = useState(false)
  const [elapsed, tick] = useState(0),
    [countdown, count] = useState(0),
    [checking, check] = useState(false)
  const [visible, show] = useState(true),
    [scrub, drag] = useState<number>()
  const url = useRef(''),
    hide = useRef<number>(0)
  const c = state?.clock,
    me = state?.seats[role],
    them = state?.seats[other(role)]
  const loaded = !!name && !!controller.current?.movie && !!me?.file && !checking
  const matchError = !!(state && loaded && them?.file && !matches(state))
  const together = !!state && ready(state)
  const playing = !!c?.playing,
    started = !!c?.started
  const unread = notes.filter((n) => n.role !== role).at(-1)?.id || ''
  const duration = me?.file?.duration || 0
  const p = () => controller.current!
  function reveal() {
    show(true)
    clearTimeout(hide.current)
    if (playing)
      hide.current = window.setTimeout(() => show(false), 4000 + Math.max(0, (c?.at || 0) - p().now()))
  }
  useEffect(() => {
    const v = video.current!
    const player = (controller.current = new Player(v, role, setState, notify, setOnline, setNotes))
    return () => {
      player.close()
      URL.revokeObjectURL(url.current)
      clearTimeout(hide.current)
    }
  }, [])
  useEffect(() => {
    reveal()
    if (!c?.playing) {
      count(0)
      return
    }
    const update = () => count(Math.max(0, Math.ceil((c.at - p().now()) / 1000)))
    update()
    const timer = setInterval(update, 150)
    return () => clearInterval(timer)
  }, [c?.rev])
  useEffect(() => {
    if (open) mark(unread)
  }, [open, unread])
  function choose(f: File) {
    p().reset()
    expand(false)
    notify('')
    check(true)
    title(f.name.replace(/\.[^.]+$/, ''))
    const v = video.current!
    URL.revokeObjectURL(url.current)
    const src = (url.current = URL.createObjectURL(f))
    v.onloadedmetadata = async () => {
      try {
        const info = await inspect(f, v.duration)
        if (url.current !== src) return
        p().movie = info
        if (p().connected) p().socket.emit('file', info)
      } catch {
        notify('Could not check this file. Try an H.264 MP4 with AAC audio.')
      } finally {
        if (url.current === src) check(false)
      }
    }
    v.onerror = () => {
      if (url.current !== src) return
      p().reset()
      check(false)
      notify('This file cannot play here. Choose an H.264 MP4 with AAC audio.')
    }
    v.src = src
    v.load()
  }
  function seek(pos: number) {
    p().command('seek', pos)
    reveal()
  }
  function play() {
    p().command(playing ? 'pause' : 'play')
    reveal()
  }
  const full = !!(name && started && me?.ready && !matchError && expanded)
  const status = !online
    ? 'Reconnecting'
    : matchError
      ? 'Different files'
      : together
        ? playing
          ? 'Playing together'
          : 'Both ready'
        : them?.online
          ? 'Both here'
          : 'Room open'
  const hint = matchError
    ? 'Your copies differ. Choose the same movie file on both phones.'
    : error || state?.reason || ''
  const pick = () => input.current?.click()
  const panel = (
    <button className="voice" aria-label="Voice notes" onClick={() => voice(true)}>
      <Microphone />
      {unread !== seen && <i />}
    </button>
  )
  return (
    <main className={full ? 'wide' : ''}>
      <section className={'card ' + (name ? 'selected' : '')}>
        <input
          ref={input}
          hidden
          type="file"
          accept="video/*,.mkv,.mov,.mp4"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) choose(f)
            e.target.value = ''
          }}
        />
        <div
          className={
            'frame ' +
            (name ? '' : 'art') +
            ' ' +
            (playing && !visible && !hint && online ? 'clean' : '')
          }
          onPointerDown={reveal}
          onKeyDown={reveal}
        >
          <video
            playsInline
            ref={video}
            preload="auto"
            hidden={!name}
            onTimeUpdate={(e) => tick(e.currentTarget.currentTime)}
            onClick={reveal}
          />
          <header className="row justify-between">
            <Brand />
            <span className={'badge ' + (online && !matchError ? 'good' : '')}>
              <i />
              {status}
            </span>
          </header>
          {countdown > 0 && <div className="counter">{countdown}</div>}
          {full && (hint || !online) && <div className="notice">{hint || 'Reconnecting…'}</div>}
          {name && started && me?.ready && (
            <div className="controls">
              <input
                type="range"
                aria-label="Movie position"
                disabled={!together}
                min={0}
                max={duration}
                value={scrub ?? elapsed}
                step={0.1}
                onChange={(e) => drag(+e.target.value)}
                onPointerUp={(e) => {
                  seek(+e.currentTarget.value)
                  drag(undefined)
                }}
                onPointerCancel={() => drag(undefined)}
                onKeyUp={(e) => {
                  seek(+e.currentTarget.value)
                  drag(undefined)
                }}
              />
              <div className="row">
                <button
                  aria-label="Back 10 seconds"
                  disabled={!together}
                  onClick={() => seek(elapsed - 10)}
                >
                  <ArrowCounterClockwise />
                  <em>10</em>
                </button>
                <button
                  aria-label={playing ? 'Pause' : 'Play'}
                  disabled={!online || (!playing && !together)}
                  onClick={play}
                >
                  {playing ? <Pause weight="fill" /> : <Play weight="fill" />}
                </button>
                <button
                  aria-label="Forward 10 seconds"
                  disabled={!together}
                  onClick={() => seek(elapsed + 10)}
                >
                  <ArrowClockwise />
                  <em>10</em>
                </button>
                <span className="timer">
                  {time(scrub ?? elapsed)} <span>/ {time(duration)}</span>
                </span>
                {panel}
                <button
                  aria-label={expanded ? 'Exit cinema' : 'Expand cinema'}
                  onClick={() => expand(!expanded)}
                >
                  {expanded ? <ArrowsIn /> : <ArrowsOut />}
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="content">
          <small>
            {role === 'host' ? 'YOUR ROOM' : 'MOVIE NIGHT'}
            {name && duration ? '  ·  ' + time(duration) : ''}
          </small>
          <h1>{name || 'Choose a movie'}</h1>
          {!name && (
            <p className="sub">
              Pick the same downloaded file on both phones. The movie stays on your device.
            </p>
          )}
          <div className="seats">
            {[me, them].map((seat, i) => (
              <div className="row" key={i}>
                <b>{i ? 'Partner' : 'You'}</b>
                <span className={seat?.ready && seat.online ? 'ok' : ''}>
                  {!seat?.online ? (
                    'Waiting to join'
                  ) : seat.ready ? (
                    <>
                      <CheckCircle weight="fill" /> Ready
                    </>
                  ) : seat.file ? (
                    'File selected'
                  ) : (
                    'Choosing a file'
                  )}
                </span>
              </div>
            ))}
          </div>
          {hint && <p role="status">{hint}</p>}
          {!loaded || matchError ? (
            <button className="main" disabled={!online || checking} onClick={pick}>
              <FileVideo />
              {checking ? 'Checking file…' : matchError ? 'Choose another file' : 'Choose local file'}
            </button>
          ) : !me?.ready ? (
            <button className="main" disabled={!online} onClick={() => p().enable()}>
              <SpeakerHigh />
              Enable playback
            </button>
          ) : !started ? (
            <button className="main" disabled={!together || role !== 'host' || !online} onClick={play}>
              <Play weight="fill" />
              {!together
                ? 'Waiting for partner'
                : role === 'host'
                  ? 'Start together'
                  : 'Waiting for host'}
            </button>
          ) : (
            <button
              className="main"
              onClick={() => {
                expand(true)
                reveal()
              }}
            >
              <ArrowsOut />
              Cinema view
            </button>
          )}
          <footer className="row justify-between">
            {name && (
              <button onClick={pick} disabled={playing || checking}>
                <FileVideo />
                Change file
              </button>
            )}
            <button onClick={() => voice(true)} disabled={!online}>
              <Microphone />
              {seen !== unread ? 'New voice note' : 'Voice notes'}
            </button>
          </footer>
        </div>
        {open && (
          <Voice
            role={role}
            notes={notes}
            close={() => {
              voice(false)
              reveal()
            }}
          />
        )}
      </section>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
