import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Play,
  FileVideo,
  DownloadSimple,
  Check,
  Microphone,
  ChatCircle,
  Gift as GiftIcon,
  SpeakerHigh,
  ArrowsOut,
  ArrowCounterClockwise,
  Stop,
  FilmStrip,
} from '@phosphor-icons/react'
import {
  matches,
  ready,
  other,
  type Emoji,
  type Gift,
  type Surprise,
  type Message,
  type Note,
  type Role,
  type State,
} from '../shared/room'
import { Player, inspect } from './player'
import { HoldMic, movie, quietVoice, VoicePop } from './Voice'
import { Chat } from './Chat'
import { Photo } from './Photo'
import { forgetPictures } from './picture'
import { GiftLayer, arrange } from './Gifts'
import { Planner } from './Surprises'
import { Conversation, type Content, type Entry } from './conversation'
import { Floats, GIF_PAGE, QuickEmoji, gifUrl, useFloats } from './Reactions'
import { canTurnScreen, Controls, fillScreen, time, SeatRow, useWakeLock } from './Screen'

export function Brand() {
  return (
    <div className="brand row">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
        <path d="M16 28 4 16C-4 6 9 -1 16 7 23 -1 36 6 28 16Z" />
        <path d="M14 11 21 15 14 19Z" strokeLinejoin="round" strokeWidth="1.8" />
      </svg>
      UsFlix
    </div>
  )
}
export function Cinema({ role }: { role: Role }) {
  const video = useRef<HTMLVideoElement>(null),
    controller = useRef<Player | null>(null),
    input = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<State>(),
    [name, title] = useState(''),
    [error, notify] = useState('')
  const [online, setOnline] = useState(false),
    [notes, setNotes] = useState<Note[]>([])
  const [talking, setTalking] = useState(false),
    [popped, pop] = useState<Note | null>(null),
    [seen, mark] = useState(''),
    [full, expand] = useState(false),
    [turned, turn] = useState(false)
  const [elapsed, tick] = useState(0),
    [countdown, count] = useState(0),
    [checking, check] = useState(false)
  const [visible, show] = useState(true),
    [locked, lock] = useState(false),
    [muted, mute] = useState(false)
  const [preview, previewMode] = useState<'off' | 'starting' | 'playing' | 'checked'>('off')
  const [rtt, latency] = useState<number>(),
    [resolution, quality] = useState(0)
  const talk = useRef<Conversation | null>(null),
    draft = useRef(''),
    lastTap = useRef<{ at: number; x: number; y: number } | null>(null),
    tapTimer = useRef<number>(0),
    toastTimer = useRef<number>(0)
  const [panel, openPanel] = useState<'' | 'chat' | 'surprises'>('')
  const chatting = panel === 'chat',
    chat = (on: boolean) => openPanel(on ? 'chat' : '')
  const [plans, setPlans] = useState<Surprise[]>([]),
    [gifts, setGifts] = useState<Gift[]>([]),
    [reveals, setReveals] = useState<Gift[]>([])
  const reading = useRef('')
  const [skippedSeen, noteSkipped] = useState(0)
  const [entries, setEntries] = useState<Entry[]>([]),
    [read, markRead] = useState(''),
    [toast, setToast] = useState<Message | null>(null),
    [gifs, setGifs] = useState<string[]>([]),
    [quiet, setQuietState] = useState(() => localStorage.getItem('usflix-quiet') === '1')
  const { floats, add: float, clear: clearFloats } = useFloats()
  // Socket callbacks outlive a render, so they read the current view from here.
  const view = useRef({ chatting, quiet })
  view.current = { chatting, quiet }
  const url = useRef(''),
    hide = useRef<number>(0),
    timeout = useRef<number>(0)
  const c = state?.clock,
    me = state?.seats[role],
    them = state?.seats[other(role)]
  const loaded = !!name && !!controller.current?.movie && !!me?.file && !checking && !me.reselect
  const different = !!(state && loaded && them?.file && !them.reselect && !matches(state))
  const together = online && !!state && ready(state)
  const playing = !!c?.playing,
    started = !!c?.started
  const unread = notes.filter((n) => n.role !== role).at(-1)?.id || ''
  const newest = entries.filter((m) => m.role !== role).at(-1)?.id || ''
  const unreadChat = (!!newest && newest !== read) || (!!unread && unread !== seen)
  const duration = me?.file?.duration || 0
  const p = () => controller.current!
  const active = !!(loaded && started && me?.ready && !different)
  const wide = active && full
  const testing = preview === 'playing' || preview === 'starting'
  const over = !!controller.current?.over,
    unplayable = !!controller.current?.unplayable
  const titleText = state?.details.title || name || (over ? 'Movie night' : 'Choose a movie')
  useWakeLock(playing && active && online)
  function reveal() {
    show(true)
    clearTimeout(hide.current)
    if (playing)
      hide.current = window.setTimeout(() => show(false), 3600 + Math.max(0, (c?.at || 0) - p().now()))
  }
  useEffect(() => {
    const v = video.current!
    // Messages that were here before this phone joined do not pop up.
    let known: Set<string> | undefined
    const player = (controller.current = new Player(
      v,
      role,
      setState,
      notify,
      setOnline,
      (list) => {
        setNotes(list)
        const fresh = known && list.filter((n) => n.role !== role && !known!.has(n.id)).at(-1)
        known = new Set(list.map((n) => n.id))
        if (!list.length) pop(null)
        else if (fresh && !view.current.quiet && !view.current.chatting) pop(fresh)
      },
      latency,
      previewMode,
    ))
    const conversation = (talk.current = new Conversation(
      player.socket,
      role,
      setEntries,
      (m) => {
        if (view.current.quiet) return
        if (m.gif) float({ gif: m.gif })
        // A photo being looked at is not replaced. The new message waits in the chat.
        else if (
          m.role !== role &&
          !view.current.chatting &&
          !document.querySelector('dialog.viewer[open]')
        ) {
          setToast(m)
          clearTimeout(toastTimer.current)
          toastTimer.current = window.setTimeout(() => setToast(null), m.photo ? 9000 : 5000)
        }
      },
      (r) => {
        if (!view.current.quiet) float({ emoji: r.emoji })
      },
    ))
    const shown = new Set<string>()
    player.socket.on('surprises', setPlans)
    player.socket.on('gifts', setGifts)
    player.socket.on('gift', (gift: Gift, received?: (shown: boolean) => void) => {
      // Stay silent while the page is hidden. The server offers the gift again.
      if (document.hidden) return received?.(false)
      if (!shown.has(gift.id)) {
        shown.add(gift.id)
        const { quiet } = view.current,
          current = reading.current
        setReveals((all) => arrange(all, gift, current, quiet))
      }
      received?.(true)
    })
    player.socket.on('disconnect', (reason) => {
      if (reason !== 'io server disconnect') return
      forgetPictures()
      setPlans([])
      setGifts([])
      setReveals([])
    })
    return () => {
      conversation.close()
      quietVoice()
      forgetPictures()
      player.close()
      clearTimeout(tapTimer.current)
      clearTimeout(toastTimer.current)
      URL.revokeObjectURL(url.current)
      clearTimeout(hide.current)
      clearTimeout(timeout.current)
    }
  }, [])
  useEffect(() => {
    reveal()
    if (!c?.playing) {
      count(0)
      return
    }
    const update = () => {
      const n = Math.ceil((c.at - p().now()) / 1000)
      count(n > 0 && n <= 3 ? n : 0)
      if (n <= 0) clearInterval(timer)
    }
    const timer = setInterval(update, 100)
    update()
    return () => clearInterval(timer)
  }, [c?.rev, online])
  useEffect(() => {
    if (!active) {
      lock(false)
      expand(false)
      return
    }
    const media = window.matchMedia(
      // The minimum width keeps an open portrait keyboard from looking like a rotation.
      '(orientation: landscape) and (max-height: 620px) and (min-width: 500px)',
    )
    const upright = window.matchMedia('(orientation: portrait)')
    let sideways = false
    function orient() {
      if (media.matches) {
        sideways = true
        expand(true)
      } else if (upright.matches && sideways) {
        // Turning the phone back up leaves cinema view, like other video apps.
        sideways = false
        expand(false)
      }
    }
    orient()
    media.addEventListener('change', orient)
    upright.addEventListener('change', orient)
    return () => {
      media.removeEventListener('change', orient)
      upright.removeEventListener('change', orient)
    }
  }, [active])
  useEffect(() => {
    if (!wide) {
      turn(false)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      return
    }
    // Leaving full screen with the phone's own back gesture leaves cinema view too.
    let filled = !!document.fullscreenElement
    function change() {
      if (filled && !document.fullscreenElement) expand(false)
      filled = !!document.fullscreenElement
    }
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [wide])
  // Runs inside the tap, because browsers allow full screen only then.
  function cinema(on: boolean) {
    expand(on)
    reveal()
    if (!on) return
    if (!canTurnScreen()) return turn(true)
    void fillScreen(true).then((done) => turn(!done))
  }
  // A voice message pauses the movie on both phones and then continues it, unless somebody
  // pressed something else in the meantime.
  useEffect(() => {
    let expected = 0,
      retry = 0
    movie.hold = () => {
      clearTimeout(retry)
      const clock = p().state?.clock
      if (!clock?.playing) return
      expected = clock.rev + 1
      p().command('listen')
    }
    movie.release = () => {
      let tries = 0
      const resume = () => {
        const clock = p().state?.clock
        if (!expected || !clock || clock.rev > expected) expected = 0
        else if (clock.rev === expected) {
          expected = 0
          if (!clock.playing) p().command('play')
        } else if (++tries < 15) retry = window.setTimeout(resume, 200)
        else expected = 0
      }
      resume()
    }
    return () => {
      clearTimeout(retry)
      movie.hold = movie.release = () => {}
    }
  }, [])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      // An open dialog closes itself first.
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
      if (panel) openPanel('')
      else if (!wide) return
      else if (locked) lock(false)
      else expand(false)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [wide, locked, panel])
  useEffect(() => {
    if (chatting) {
      markRead(newest)
      mark(unread)
      setToast(null)
      pop(null)
    }
  }, [chatting, newest, unread])
  const loadGifs = useCallback(() => {
    fetch('/api/gifs')
      .then((r) => (r.ok ? r.json() : []))
      .then(setGifs)
      .catch(() => {
        /* The movie and chat work without GIFs. The tray asks again when opened. */
      })
  }, [])
  useEffect(() => {
    if (online) loadGifs()
  }, [online])
  const favorites = gifs.slice(0, GIF_PAGE).join()
  useEffect(() => {
    if (!favorites) return
    const queue = favorites.split(',')
    let stopped = false
    function next() {
      const id = stopped ? undefined : queue.shift()
      if (!id) return
      const image = new Image()
      image.onload = image.onerror = next
      image.src = gifUrl(id)
    }
    const timer = setTimeout(next, 1500)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [favorites])
  const setQuiet = useCallback((value: boolean) => {
    localStorage.setItem('usflix-quiet', value ? '1' : '0')
    setQuietState(value)
    if (value) {
      clearFloats()
      setToast(null)
      pop(null)
    }
  }, [])
  const react = useCallback((emoji: Emoji) => {
    if (talk.current?.react(emoji) && !view.current.quiet) float({ emoji })
  }, [])
  const send = useCallback((content: Content) => talk.current!.send(content), [])
  const retry = useCallback((id: string) => talk.current!.retry(id), [])
  const discard = useCallback((id: string) => talk.current!.discard(id), [])
  const heard = useCallback(() => popped && mark(popped.id), [popped])
  const closePop = useCallback(() => pop(null), [])
  const closePanel = useCallback(() => openPanel(''), [])
  const position = useCallback(
    () => (controller.current?.state?.clock.started ? video.current!.currentTime : 0),
    [],
  )
  const skipped = plans.filter((s) => s.status === 'skipped').length
  const planAlert = skipped > skippedSeen
  useEffect(() => {
    if (panel === 'surprises' || skipped < skippedSeen) noteSkipped(skipped)
  }, [panel, skipped])
  // Wait before acting on one tap. Showing the controls at once would put the timeline
  // under the second tap of a heart and move the movie.
  function tap(e: { timeStamp: number; clientX: number; clientY: number }) {
    const last = lastTap.current
    clearTimeout(tapTimer.current)
    // Turning the phone opened cinema view without a tap, so full screen has to wait for one.
    if (wide && !turned && !document.fullscreenElement && canTurnScreen()) void fillScreen(false)
    if (
      active &&
      !locked &&
      last &&
      e.timeStamp - last.at < 300 &&
      Math.hypot(e.clientX - last.x, e.clientY - last.y) < 60
    ) {
      lastTap.current = null
      react('❤️')
      return
    }
    lastTap.current = { at: e.timeStamp, x: e.clientX, y: e.clientY }
    const hideNow = visible && playing && !locked
    tapTimer.current = window.setTimeout(() => (hideNow ? show(false) : reveal()), 300)
  }
  function choose(f: File) {
    p().reset()
    expand(false)
    notify('')
    check(true)
    quality(0)
    mute(false)
    p().socket.emit('checking', true)
    title(f.name.replace(/\.[^.]+$/, ''))
    const v = video.current!
    URL.revokeObjectURL(url.current)
    const src = (url.current = URL.createObjectURL(f))
    function fail() {
      if (url.current !== src) return
      clearTimeout(timeout.current)
      p().reset()
      check(false)
      title('')
      notify(
        'Could not play this file. Check that it finished downloading. It should be an MP4 with H.264 video and AAC sound, opened in Safari or Chrome.',
      )
      URL.revokeObjectURL(src)
      url.current = ''
    }
    clearTimeout(timeout.current)
    timeout.current = window.setTimeout(fail, 20000)
    v.onloadedmetadata = async () => {
      try {
        const info = await inspect(f, v.duration)
        if (url.current !== src) return
        clearTimeout(timeout.current)
        quality(v.videoHeight)
        p().movie = info
        if (p().connected) p().socket.emit('file', info)
        check(false)
      } catch {
        fail()
      }
    }
    v.onerror = fail
    v.src = src
    v.load()
  }
  const status = !online
    ? error
      ? 'Disconnected'
      : 'Reconnecting'
    : different
      ? 'Different files'
      : !them?.online
        ? them?.file
          ? 'Partner offline'
          : 'Room open'
        : together
          ? playing
            ? 'Playing together'
            : 'Both ready'
          : 'Both here'
  const hint =
    error ||
    (!online
      ? 'Reconnecting. This usually takes a few seconds.'
      : different
        ? 'You each have a different copy. Choose the same movie file on both phones.'
        : them?.file && !them.online
          ? 'Your partner lost the connection. The movie waits until they are back.'
          : state?.reason || '')
  // What this phone is waiting for, once its own steps are done.
  const waiting = !them?.online
    ? 'You are all set. Waiting for your partner to join.'
    : them.file && !them.reselect
      ? 'You are all set. Your partner is checking the picture and sound.'
      : 'You are all set. Your partner is choosing the movie file.'
  const pick = () => input.current?.click()
  const resume = (!started && together && state?.resume) || 0
  const download = state?.details.download
  const longLatency = (rtt ?? 0) > 500
  const soundCheck = loaded && !me?.ready && !different
  const mode = active || testing
  const disabled = !online || checking
  return (
    <main
      className={
        (wide ? 'wide ' : '') + (wide && turned && !panel ? 'turned ' : '') + (panel ? 'chatting' : '')
      }
    >
      <section className={'card room ' + (mode ? 'selected' : '')}>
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
            (mode ? '' : 'art') +
            ' ' +
            (active && playing && !visible && !hint && !talking && online ? 'clean' : '')
          }
        >
          <video
            playsInline
            ref={video}
            preload="auto"
            hidden={!name}
            className={mode ? '' : 'standby'}
            onTimeUpdate={(e) => tick(e.currentTarget.currentTime)}
            onClick={tap}
          />
          <header className="row justify-between">
            <Brand />
            <div className="row">
              {wide && (
                <div className="pair">
                  <div className="avatar guest" />
                  <div className="avatar host" />
                </div>
              )}
              <span
                aria-live="polite"
                className={
                  'badge ' +
                  (online && !different && !longLatency && (!them?.file || them.online) ? 'good' : '')
                }
              >
                <i />
                {status}
              </span>
            </div>
          </header>
          {countdown > 0 && active && (
            <div className="counter" key={countdown}>
              {countdown}
            </div>
          )}
          {!quiet && <Floats floats={floats} />}
          <div className="pops" aria-live="polite">
            {popped && !quiet && !chatting && !testing && (
              <VoicePop key={popped.id} note={popped} heard={heard} close={closePop} />
            )}
            {toast && !quiet && !chatting && (
              <div className={'toast ' + (toast.photo ? 'withPhoto' : '')} key={toast.id}>
                <div className={'avatar ' + toast.role} aria-hidden="true" />
                {toast.photo ? (
                  <Photo
                    className="popPhoto"
                    path={'/api/pictures/' + toast.photo.id}
                    caption={toast.text}
                    opened={() => {
                      clearTimeout(toastTimer.current)
                      markRead(toast.id)
                    }}
                    closed={() => setToast(null)}
                  >
                    <span className="what">
                      <b>{toast.text || 'A photo for you'}</b>
                      <small>Tap to open</small>
                    </span>
                  </Photo>
                ) : (
                  <p>{toast.text}</p>
                )}
              </div>
            )}
          </div>
          {reveals[0] && !testing && (
            <GiftLayer
              key={reveals[0].id}
              gift={reveals[0]}
              quiet={quiet}
              reading={() => {
                reading.current = reveals[0].id
              }}
              close={() => {
                const { id } = reveals[0]
                reading.current = ''
                setReveals((all) => all.filter((g) => g.id !== id))
              }}
            />
          )}
          {(wide || !!panel) && hint && <div className="notice">{hint}</div>}
          {preview === 'playing' && (
            <button className="stopPreview" onClick={() => p().finishPreview()}>
              <Stop weight="fill" />
              Stop preview
            </button>
          )}
          {active && (
            <Controls
              playing={playing}
              online={online}
              together={together}
              elapsed={elapsed}
              duration={duration}
              full={wide}
              setFull={cinema}
              locked={wide && locked}
              setLock={lock}
              muted={muted}
              mute={() => {
                video.current!.muted = !muted
                mute(!muted)
              }}
              command={(action, pos) => {
                p().command(action, pos)
                reveal()
              }}
              skip={(seconds) => {
                p().skip(seconds)
                reveal()
              }}
              talking={setTalking}
              unreadChat={unreadChat}
              chat={() => chat(true)}
              plan={role === 'host' ? () => openPanel('surprises') : undefined}
              planAlert={planAlert}
              react={(e) => {
                react(e)
                reveal()
              }}
              reveal={reveal}
            />
          )}
        </div>
        <div className="content">
          <small>
            {testing
              ? 'SOUND CHECK'
              : active && !over
                ? playing
                  ? 'NOW PLAYING'
                  : 'PAUSED'
                : 'TONIGHT’S MOVIE'}
          </small>
          <h1>{titleText}</h1>
          {loaded ? (
            <p className="meta row">
              <FilmStrip /> {time(duration)}
              {resolution > 0 ? '  ·  ' + resolution + 'p' : ''}{' '}
              {!different && !over && !playing && !testing && (
                <button onClick={pick}>
                  <FileVideo />
                  Change file
                </button>
              )}
            </p>
          ) : (
            !error && (
              <p className="sub">
                {checking
                  ? 'Checking your movie file…'
                  : 'Choose the movie file you downloaded. You both need the same one. It stays on your phone.'}
              </p>
            )
          )}
          {loaded && state?.details.title && <p className="filename">{name}</p>}
          {!over && (
            <div className="seats" aria-live="polite">
              <SeatRow seat={me} role={role} you different={different} />
              <SeatRow seat={them} role={other(role)} you={false} different={different} />
            </div>
          )}
          {hint && <p role="status">{hint}</p>}
          {over ? null : !loaded || different ? (
            <>
              <button className="main" disabled={disabled} onClick={pick}>
                <FileVideo />
                {checking ? 'Checking file…' : different ? 'Choose another file' : 'Choose local file'}
              </button>
              {download && (
                <a className="second" href={download} target="_blank" rel="noopener noreferrer">
                  <DownloadSimple />
                  Get movie · {new URL(download).hostname}
                </a>
              )}
            </>
          ) : soundCheck ? (
            preview === 'starting' ? (
              <button className="main" disabled>
                Starting preview…
              </button>
            ) : preview === 'off' ? (
              <button className="main" disabled={!online} onClick={() => p().testSound()}>
                <SpeakerHigh />
                Check picture &amp; sound
              </button>
            ) : (
              <>
                {unplayable && (
                  <button className="main" onClick={pick}>
                    <FileVideo />
                    Choose another file
                  </button>
                )}
                <p className="cue">Can you see and hear the preview?</p>
                <button
                  className={unplayable ? 'second' : 'main'}
                  disabled={!online}
                  onClick={() => p().confirm()}
                >
                  <Check weight="bold" />
                  I’m ready
                </button>
                {!testing && (
                  <button className="second" onClick={() => p().testSound()}>
                    <ArrowCounterClockwise />
                    Replay preview
                  </button>
                )}
              </>
            )
          ) : !started ? (
            <>
              <button
                className="main"
                disabled={!together || role !== 'host'}
                onClick={() => p().command(resume ? 'resume' : 'play')}
              >
                {together && role === 'host' && <Play weight="fill" />}
                {!together
                  ? 'Waiting for your partner'
                  : role === 'host'
                    ? resume
                      ? 'Continue together · ' + time(resume)
                      : 'Start together'
                    : 'Waiting for your partner to start'}
              </button>
              {!together && !hint && <p className="cue">{waiting}</p>}
              {!!resume &&
                (role === 'host' ? (
                  <button className="second" onClick={() => p().command('play')}>
                    <ArrowCounterClockwise />
                    Start from beginning
                  </button>
                ) : (
                  <p className="cue">You stopped last time at {time(resume)}</p>
                ))}
            </>
          ) : (
            <>
              <QuickEmoji react={react} disabled={!online} />
              <button className="main" onClick={() => cinema(true)}>
                <ArrowsOut />
                Cinema view
              </button>
            </>
          )}
          {!over && (
            <footer className="row justify-between">
              <button onClick={() => chat(true)} disabled={testing}>
                <ChatCircle />
                {unreadChat ? 'New message' : 'Chat'}
              </button>
              <HoldMic disabled={!online || testing} active={setTalking}>
                <Microphone />
                Hold to talk
              </HoldMic>
              {role === 'host' && (
                <button onClick={() => openPanel('surprises')} disabled={testing}>
                  <GiftIcon />
                  {planAlert ? 'Surprise skipped' : 'Surprises'}
                </button>
              )}
            </footer>
          )}
          {online && rtt !== undefined && (
            <div className={'latency ' + (longLatency ? 'slow' : '')}>
              <i />
              {longLatency ? 'Slow connection' : 'Connected'} · {rtt} ms
            </div>
          )}
        </div>
        {chatting && (
          <Chat
            role={role}
            entries={entries}
            notes={notes}
            gifts={gifts}
            gifs={gifs}
            online={online}
            quiet={quiet}
            draft={draft}
            setQuiet={setQuiet}
            send={send}
            retry={retry}
            discard={discard}
            react={react}
            loadGifs={loadGifs}
            close={closePanel}
          />
        )}
        {panel === 'surprises' && (
          <Planner
            items={plans}
            online={online}
            duration={Math.min(duration, them?.file?.duration || duration)}
            position={position}
            close={closePanel}
          />
        )}
      </section>
    </main>
  )
}
