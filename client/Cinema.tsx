import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowCounterClockwise,
  ArrowsOut,
  ChatCircle,
  Check,
  ArrowSquareOut,
  CloudArrowDown,
  DeviceMobile,
  DownloadSimple,
  FileVideo,
  GearSix,
  Gift as GiftIcon,
  Microphone,
  Phone,
  Play,
  SpeakerHigh,
  Stop,
} from '@phosphor-icons/react'
import {
  active as canWatch,
  fits,
  isHost,
  position,
  unready,
  watching,
  type Command,
  type Seat,
} from '../shared/room'
import { Brand } from './Brand'
import { useCall } from './call/useCall'
import { useDrag } from './call/useDrag'
import { CallBar, CallInvite, CallOptions } from './CallBar'
import { Chat } from './Chat'
import { useDownload } from './download/useDownload'
import { Getting, size } from './Getting'
import { siteName } from '../shared/sites'
import { GiftLayer } from './Gifts'
import { Options, type DoubleTap } from './Options'
import { Avatar, list, PersonRow } from './people'
import { morph } from './morph'
import { Photo } from './Photo'
import { Floats, GIF_PAGE, gifUrl, QuickEmoji } from './Reactions'
import { Controls, time, useWakeLock } from './Screen'
import { localFile } from './source'
import { useSubtitles } from './subtitles'
import { Planner } from './Surprises'
import { useRoom } from './useRoom'
import { useCinemaView } from './view'
import { HoldMic, VoicePop } from './Voice'

const problems = {
  denied: 'Only the host can do that in this room.',
  unready: 'Nobody is ready to watch yet.',
  waiting: 'Someone is still getting ready.',
  stale: 'Something changed at the same moment. Try again.',
  invalid: '',
}
type Panel = '' | 'chat' | 'surprises'
export function Cinema({ id, seat }: { id: string; seat: Seat }) {
  const [panel, openPanel] = useState<Panel>('')
  const chatting = panel === 'chat'
  const room = useRoom(id, seat, chatting)
  const {
    video,
    state,
    online,
    preview,
    held,
    file,
    quiet,
    notes,
    entries,
    plans,
    toast,
    popped,
    react,
  } = room
  const p = () => room.player.current!
  const input = useRef<HTMLInputElement>(null),
    hide = useRef(0),
    tapTimer = useRef(0),
    lastTap = useRef<{ at: number; x: number; y: number } | null>(null),
    draft = useRef('')
  const [elapsed, tick] = useState(0),
    [countdown, count] = useState(0),
    [visible, show] = useState(true),
    [locked, lock] = useState(false),
    [muted, mute] = useState(false),
    [volume, setVolume] = useState<number>(),
    [height, setHeight] = useState(0),
    [talking, setTalking] = useState(false),
    [options, openOptions] = useState(false),
    [trouble, setTrouble] = useState(''),
    [enlarged, enlarge] = useState(false),
    [heardNote, markNote] = useState(''),
    [read, markRead] = useState(''),
    [skippedSeen, noteSkipped] = useState(0),
    [gifs, setGifs] = useState<string[]>([]),
    [doubleTap, setTap] = useState<DoubleTap>(
      () => (localStorage.getItem('usflix-tap') as DoubleTap) || 'heart',
    )
  const subtitles = useSubtitles(video)

  const host = isHost({ seat }),
    extras = state?.settings.extras ?? true,
    me = state?.people.find((x) => x.id === id),
    film = state?.film ?? null,
    c = state?.clock
  const others = state?.people.filter((x) => x.id !== id) ?? [],
    here = others.filter((x) => x.online),
    guests = state?.people.filter((x) => !isHost(x)) ?? []
  const download = useDownload(room.player, film),
    fetching = download.active && !file.source,
    offered = !!film && seat !== 'pc' && (!!state?.settings.share || download.kept === 1)
  const call = useCall(room.player, state, id)
  const remote = !!me?.remote,
    loaded = !!file.source && !file.loading && !!me?.file && !me.checking && !me.reselect,
    different = loaded && !!film && !fits(film, me!.file)
  const playing = !!c?.playing,
    started = !!c?.started,
    testing = preview === 'playing' || preview === 'starting',
    over = !!room.player.current?.over,
    unplayable = !!room.player.current?.unplayable
  // The movie is on this screen, or this device controls it.
  const active = !!film && started && !over && (remote || (loaded && !!me?.ready && !different))
  const ready = !!state && !!me && canWatch(state, me),
    audience = state ? watching(state).length : 0,
    late = state ? unready(state).filter((x) => x.id !== id) : []
  const can = online && active && audience > 0 && p().controls
  const duration = film?.duration || me?.file?.duration || 0
  const title =
    film?.title ||
    file.source?.label ||
    (over ? 'Movie night' : film || host ? 'Choose the movie' : 'Waiting for the movie')
  useWakeLock((playing && active && online && !held) || download.active || call.phase === 'in')

  function reveal() {
    show(true)
    clearTimeout(hide.current)
    if (playing && !remote)
      hide.current = window.setTimeout(() => show(false), 3600 + Math.max(0, (c?.at || 0) - p().now()))
  }
  const { wide, turned, cinema, leave, tapped } = useCinemaView(active && !remote, reveal)
  async function command(action: Command['action'], more?: Partial<Command>) {
    reveal()
    const outcome = await p().command(action, more)
    setTrouble('error' in outcome ? problems[outcome.error] : '')
  }
  // The call fills the screen. Nobody watches the movie then, so it waits for everyone.
  const big = enlarged && call.phase === 'in',
    drag = useDrag(wide && !big, turned)
  function resizeCall(on: boolean) {
    morph(() => enlarge(on))
    if (on && playing && can) void command('pause')
  }
  useEffect(() => {
    if (call.phase !== 'in') enlarge(false)
  }, [call.phase])
  // As soon as somebody continues the movie, it needs the screen again.
  useEffect(() => {
    if (playing && big) morph(() => enlarge(false))
  }, [playing])
  useEffect(() => {
    if (!trouble) return
    const timer = setTimeout(() => setTrouble(''), 4000)
    return () => clearTimeout(timer)
  }, [trouble])
  useEffect(() => {
    const v = video.current!,
      sound = () => {
        mute(v.muted)
      },
      size = () => setHeight(v.videoHeight)
    // iPhones ignore this and keep the volume on their own buttons.
    v.volume = 0.99
    if (v.volume < 1) setVolume((v.volume = 1))
    v.addEventListener('volumechange', sound)
    v.addEventListener('loadedmetadata', size)
    return () => {
      v.removeEventListener('volumechange', sound)
      v.removeEventListener('loadedmetadata', size)
      clearTimeout(hide.current)
      clearTimeout(tapTimer.current)
    }
  }, [])
  function setLevel(v: number) {
    const level = Math.max(0, Math.min(1, v))
    setVolume((old) => (old === undefined ? old : level))
    video.current!.muted = !level
  }
  // What this person chose, and less while somebody talks in the call or in a voice message.
  const soften = room.listening ? 0.15 : call.lower ? 0.35 : 1
  useEffect(() => {
    if (volume !== undefined) video.current!.volume = volume * soften
  }, [volume, soften])
  // iPhones cannot play it more quietly, so there the movie is silent for the voice message.
  useEffect(() => {
    const v = video.current!
    if (!room.listening || volume !== undefined || v.muted) return
    v.muted = true
    return () => {
      v.muted = false
    }
  }, [room.listening])
  useEffect(() => call.hush(talking), [talking, call.mic])
  useEffect(() => {
    reveal()
    if (!c?.playing) return count(0)
    const update = () => {
      const n = Math.ceil((c.at - p().now()) / 1000)
      count(n > 0 && n <= 3 ? n : 0)
      if (n <= 0) clearInterval(timer)
    }
    const timer = setInterval(update, 100)
    update()
    return () => clearInterval(timer)
  }, [c?.rev, online])
  // Without a movie here, the position comes from the room.
  useEffect(() => {
    if (!remote || !c) return
    const update = () => tick(Math.min(position(c, p().now()), duration))
    update()
    const timer = setInterval(update, 500)
    return () => clearInterval(timer)
  }, [remote, c?.rev, c?.at, duration])
  useEffect(() => {
    if (!wide) lock(false)
  }, [wide])
  useEffect(() => subtitles.clear(), [film?.sample])

  // Buttons on headphones, keyboards and the small window mean everyone, like the ones on screen.
  useEffect(() => {
    const session = navigator.mediaSession
    if (!session || !active) return
    const actions: [MediaSessionAction, () => void][] = [
      ['play', () => (p().held ? p().rejoin() : void command('play'))],
      // Somebody who may not control the room still can stop their own device.
      ['pause', () => (p().controls ? void command('pause') : video.current!.pause())],
      ['seekbackward', () => p().skip(-10)],
      ['seekforward', () => p().skip(10)],
    ]
    const set = (name: MediaSessionAction, act: (() => void) | null) => {
      try {
        session.setActionHandler(name, act)
      } catch {
        /* Not every browser knows every button. */
      }
    }
    for (const [name, act] of actions) set(name, act)
    session.metadata = new MediaMetadata({ title: film?.title || 'UsFlix' })
    return () => {
      for (const [name] of actions) set(name, null)
    }
  }, [active, film?.title])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        if (big) resizeCall(false)
        else if (panel) openPanel('')
        else if (locked) lock(false)
        else if (wide) leave()
        return
      }
      const on = e.target as HTMLElement
      if (e.ctrlKey || e.metaKey || e.altKey || on.closest?.('input, textarea, select')) return
      if (!active || locked) return
      // A focused button keeps its own Space and Enter.
      const act: Record<string, () => void> = {
        ...(on.closest?.('button, a')
          ? {}
          : { ' ': () => can && void command(playing ? 'pause' : 'play') }),
        k: () => can && void command(playing ? 'pause' : 'play'),
        ArrowLeft: () => p().skip(-10),
        ArrowRight: () => p().skip(10),
        ArrowUp: () => setLevel((volume ?? 1) + 0.1),
        ArrowDown: () => setLevel((volume ?? 1) - 0.1),
        m: () => (video.current!.muted = !video.current!.muted),
        f: () => !remote && (wide ? leave() : cinema(true)),
        c: () => openPanel('chat'),
      }
      const run = act[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (!run || (e.repeat && !e.key.startsWith('Arrow'))) return
      e.preventDefault()
      run()
      reveal()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })

  // Conversation
  const unreadNote = notes.filter((n) => !room.mine(n.by)).at(-1)?.id || '',
    newest = entries.filter((m) => !room.mine(m.by)).at(-1)?.id || ''
  const unreadChat = (!!newest && newest !== read) || (!!unreadNote && unreadNote !== heardNote)
  useEffect(() => {
    if (!chatting) return
    markRead(newest)
    markNote(unreadNote)
    room.setToast(null)
    room.pop(null)
  }, [chatting, newest, unreadNote])
  const loadGifs = useCallback(() => {
    fetch('/api/gifs')
      .then((r) => (r.ok ? r.json() : []))
      .then(setGifs)
      .catch(() => {
        /* The movie and chat work without GIFs. The tray asks again when opened. */
      })
  }, [])
  useEffect(() => {
    if (online && extras) loadGifs()
  }, [online, extras])
  const favorites = gifs.slice(0, GIF_PAGE).join()
  useEffect(() => {
    if (!favorites || !extras) return
    const queue = favorites.split(',')
    let stopped = false
    function next() {
      const gif = stopped ? undefined : queue.shift()
      if (!gif) return
      const image = new Image()
      image.onload = image.onerror = next
      image.src = gifUrl(gif)
    }
    const timer = setTimeout(next, 1500)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [favorites, extras])
  const heard = useCallback(() => popped && markNote(popped.id), [popped])
  const closePop = useCallback(() => room.pop(null), [])
  const closePanel = useCallback(() => openPanel(''), [])
  const moviePosition = useCallback(() => {
    const clock = p().state?.clock
    return clock?.started ? position(clock, p().now()) : 0
  }, [])
  const names = useRef(new Map<string, string>())
  for (const x of state?.people ?? []) names.current.set(x.id, x.name)
  const nameOf = useCallback((who: string) => names.current.get(who) ?? 'your guest', [])
  const skipped = plans.filter((s) => s.status === 'skipped').length,
    planAlert = skipped > skippedSeen
  useEffect(() => {
    if (panel === 'surprises' || skipped < skippedSeen) noteSkipped(skipped)
  }, [panel, skipped])

  // Wait before acting on one tap. Showing the controls at once would put the timeline
  // under the second tap of a heart and move the movie.
  function tap(e: { timeStamp: number; clientX: number; clientY: number }) {
    const last = lastTap.current
    clearTimeout(tapTimer.current)
    tapped()
    if (
      active &&
      !locked &&
      last &&
      e.timeStamp - last.at < 300 &&
      Math.hypot(e.clientX - last.x, e.clientY - last.y) < 60
    ) {
      lastTap.current = null
      if (doubleTap === 'heart') return react('❤️')
      const box = video.current!.getBoundingClientRect()
      // In turned cinema view the movie runs down the screen.
      const back = turned ? e.clientY < box.top + box.height / 2 : e.clientX < box.left + box.width / 2
      p().skip(back ? -10 : 10)
      return reveal()
    }
    lastTap.current = { at: e.timeStamp, x: e.clientX, y: e.clientY }
    const hideNow = visible && playing && !locked
    tapTimer.current = window.setTimeout(() => (hideNow ? show(false) : reveal()), 300)
  }
  function choose(f: File) {
    leave()
    setHeight(0)
    void download.drop()
    void p().load(localFile(f))
  }
  async function leaveRoom() {
    await fetch('/api/leave', { method: 'POST' }).catch(() => {})
    location.reload()
  }
  const floatVideo = video.current as
    (HTMLVideoElement & { webkitSetPresentationMode?: (mode: string) => void }) | null
  const canFloat =
    active && !remote && (document.pictureInPictureEnabled || !!floatVideo?.webkitSetPresentationMode)
  function openSmallWindow() {
    openOptions(false)
    if (document.pictureInPictureEnabled) void floatVideo!.requestPictureInPicture().catch(() => {})
    else floatVideo!.webkitSetPresentationMode!('picture-in-picture')
  }

  const status = !online
    ? over
      ? 'Disconnected'
      : 'Reconnecting'
    : active && playing
      ? audience + ' watching'
      : here.length
        ? here.length + 1 + ' here'
        : 'Room open'
  const hint =
    room.error ||
    trouble ||
    (!online && !over
      ? 'Reconnecting. This usually takes a few seconds.'
      : different
        ? host && seat === 'phone'
          ? 'This is not the movie chosen on the PC. Choose the same file here.'
          : 'This is a different file. Ask the host for the same movie file.'
        : held && playing
          ? 'The movie goes on without this device.'
          : state?.reason || '')
  const pick = () => input.current?.click()
  const resume = (!started && state?.resume) || 0,
    lateNames = list(late.map((x) => x.name))
  const mode = active || testing,
    disabled = !online || file.loading,
    slow = online && (room.rtt ?? 0) > 500
  const start = (partial = false) => command(resume ? 'resume' : 'play', partial ? { partial } : {})
  const remoteSwitch = seat === 'phone' && !over && !(started && me?.ready) && (
    <button className="second" disabled={!online} onClick={() => p().socket.emit('remote', !remote)}>
      <DeviceMobile />
      {remote ? 'Watch on this phone' : 'Use as a remote control'}
    </button>
  )
  // A copy on this device is quicker than any website.
  const site = film?.link && download.kept !== 1 ? siteName(film.link) : ''
  const elsewhere = site && (
    <a className={offered ? 'second' : 'main'} href={film!.link} target="_blank" rel="noreferrer">
      <ArrowSquareOut />
      {offered ? 'Download from ' + site : 'Download the movie'}
    </a>
  )
  function steps() {
    if (over) return null
    if (!remote && (!loaded || different)) {
      if (seat === 'pc')
        return (
          <p className="cue">
            {file.loading ? 'Opening the movie…' : 'Choose the movie on the UsFlix dashboard.'}
          </p>
        )
      if (fetching) return null
      return (
        <>
          <div className="offer">
            {offered || site ? <CloudArrowDown /> : <FileVideo />}
            <p>
              <b>
                {!offered
                  ? site
                    ? 'Get the movie'
                    : 'Open your copy'
                  : download.kept === 1
                    ? 'The movie is on this device'
                    : download.kept
                      ? 'Part of the movie is here'
                      : 'Get the movie'}
              </b>
              <span>
                {file.loading
                  ? 'Checking your movie file…'
                  : !offered && site
                    ? size(film!.bytes) +
                      ' from ' +
                      site +
                      '. It opens in a new tab. When you have the file, come back and choose it here.'
                    : !offered
                      ? 'Everyone plays their own copy of the same file. It stays on your device.'
                      : download.kept === 1
                        ? 'You can watch it without downloading it again.'
                        : size(film!.bytes) + ' from the host’s PC. It opens by itself when it is here.'}
              </span>
            </p>
          </div>
          {offered && (
            <button className="main" disabled={disabled} onClick={() => void download.start()}>
              <DownloadSimple weight="bold" />
              {download.kept === 1
                ? 'Watch the downloaded copy'
                : download.kept
                  ? 'Continue the download'
                  : 'Download the movie'}
            </button>
          )}
          {elsewhere}
          {(offered || site) && <p className="or">Already have the same file?</p>}
          <button className={offered || site ? 'second' : 'main'} disabled={disabled} onClick={pick}>
            <FileVideo />
            {file.loading ? 'Checking file…' : different ? 'Choose another file' : 'Choose local file'}
          </button>
          {remoteSwitch}
        </>
      )
    }
    if (!remote && !me?.ready) {
      if (preview === 'starting')
        return (
          <button className="main" disabled>
            Starting preview…
          </button>
        )
      if (preview === 'off')
        return (
          <button className="main" disabled={!online} onClick={() => p().testSound()}>
            <SpeakerHigh />
            Check picture &amp; sound
          </button>
        )
      return (
        <>
          {unplayable && seat !== 'pc' && (
            <button className="main" onClick={pick}>
              <FileVideo />
              Choose another file
            </button>
          )}
          <p className="cue">Can you see and hear the movie?</p>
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
    }
    if (started)
      return (
        <>
          {!remote && (
            <button className="main" onClick={() => cinema(true)}>
              <ArrowsOut />
              Cinema view
            </button>
          )}
          <QuickEmoji react={react} disabled={!online} />
        </>
      )
    if (!host)
      return (
        <p className="cue">
          {film
            ? 'You are all set. The host starts the movie' + (resume ? ' at ' + time(resume) : '') + '.'
            : 'You are all set. Waiting for the host to choose the movie.'}
        </p>
      )
    const alone = !here.some((x) => !x.remote),
      possible = online && audience > 0
    return (
      <>
        <button className="main" disabled={!possible || !!late.length || alone} onClick={() => start()}>
          {possible && !late.length && !alone && <Play weight="fill" />}
          {alone
            ? 'Waiting for someone to join'
            : late.length
              ? 'Waiting for ' + lateNames
              : !possible
                ? 'Nobody is ready yet'
                : resume
                  ? 'Continue together · ' + time(resume)
                  : 'Start together'}
        </button>
        {/* Starting without somebody is always a choice, never an accident. */}
        {possible && !!late.length && (
          <button className="second" onClick={() => start(true)}>
            <Play weight="fill" />
            Start without {lateNames}
          </button>
        )}
        {possible && !!resume && !alone && !late.length && (
          <button className="second" onClick={() => command('play')}>
            <ArrowCounterClockwise />
            Start from the beginning
          </button>
        )}
        {remoteSwitch}
      </>
    )
  }
  const next = steps()
  const callBar = state && (
    <CallBar
      {...{ call, state, id, big }}
      resize={resizeCall}
      movie={!active ? '' : playing ? 'The movie goes on' : 'Movie paused'}
    />
  )
  return (
    <main
      className={(wide ? 'wide ' : '') + (turned && !panel ? 'turned ' : '') + (panel ? 'chatting' : '')}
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
            (mode && !remote ? '' : 'art') +
            (active && playing && !visible && !hint && !talking && online && !remote ? ' clean' : '')
          }
          onPointerMove={(e) => e.pointerType === 'mouse' && active && reveal()}
        >
          <video
            playsInline
            ref={video}
            preload="auto"
            hidden={!file.source}
            className={mode && !remote ? '' : 'standby'}
            onTimeUpdate={(e) => !remote && tick(e.currentTarget.currentTime)}
            onClick={tap}
          />
          <header className="row justify-between">
            <Brand />
            {wide && <b className="filmName">{title}</b>}
            <span
              aria-live="polite"
              className={'badge ' + (online && !different && !slow ? 'good' : '')}
            >
              <i />
              {status}
            </span>
          </header>
          {countdown > 0 && active && (
            <div className="counter" key={countdown}>
              {countdown}
            </div>
          )}
          {subtitles.line && active && !remote && <p className="subtitle">{subtitles.line}</p>}
          {!quiet && <Floats floats={room.floats} />}
          <div className="pops" aria-live="polite">
            {popped && !quiet && !chatting && !testing && (
              <VoicePop key={popped.id} note={popped} heard={heard} close={closePop} />
            )}
            {toast && !quiet && !chatting && (
              <div className={'toast ' + (toast.photo ? 'withPhoto' : '')} key={toast.id}>
                <Avatar by={toast.by} />
                {toast.photo ? (
                  <Photo
                    className="popPhoto"
                    path={'/api/pictures/' + toast.photo.id}
                    caption={toast.text}
                    opened={() => {
                      room.keepToast()
                      markRead(toast.id)
                    }}
                    closed={() => room.setToast(null)}
                  >
                    <span className="what">
                      <b>{toast.text || 'A photo from ' + toast.by.name}</b>
                      <small>Tap to open</small>
                    </span>
                  </Photo>
                ) : (
                  <p>
                    {here.length > 1 && <b>{toast.by.name} </b>}
                    {toast.text}
                  </p>
                )}
              </div>
            )}
          </div>
          {/* Behind the large call nobody would see it, so there it waits. */}
          {room.reveals[0] && !testing && (!big || wide) && (
            <GiftLayer
              key={room.reveals[0].id}
              gift={room.reveals[0]}
              quiet={quiet}
              reading={() => {
                room.reading.current = room.reveals[0].id
              }}
              close={() => {
                const { id: done } = room.reveals[0]
                room.reading.current = ''
                room.setReveals((all) => all.filter((g) => g.id !== done))
              }}
            />
          )}
          {held && active && !big ? (
            <div className="rejoin">
              <p>This device stopped. {playing ? 'The movie goes on.' : 'The movie is paused.'}</p>
              <button className="main" onClick={() => p().rejoin()}>
                <Play weight="fill" />
                Rejoin the movie
              </button>
            </div>
          ) : (
            (wide || !!panel) && hint && <div className="notice">{hint}</div>
          )}
          {preview === 'playing' && (
            <button className="stopPreview" onClick={() => p().finishPreview()}>
              <Stop weight="fill" />
              Stop preview
            </button>
          )}
          {wide && state && (
            <div
              className={'callOver' + (big ? ' filled' : '')}
              {...drag}
              onClick={() => !big && reveal()}
            >
              {!quiet && <CallInvite call={call} state={state} />}
              {callBar}
            </div>
          )}
          {active && !(big && wide) && (
            <Controls
              playing={playing}
              online={online}
              can={can}
              remote={remote}
              elapsed={elapsed}
              duration={duration}
              full={wide}
              setFull={(on) => (on ? cinema(true) : leave())}
              locked={wide && locked}
              setLock={lock}
              muted={muted}
              mute={() => {
                video.current!.muted = !muted
              }}
              volume={volume}
              setVolume={setLevel}
              options={() => openOptions(true)}
              command={(action, pos) => void command(action, pos === undefined ? {} : { pos })}
              skip={(seconds) => {
                p().skip(seconds)
                reveal()
              }}
              talking={extras ? setTalking : undefined}
              unreadChat={unreadChat}
              chat={() => openPanel('chat')}
              plan={host ? () => openPanel('surprises') : undefined}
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
          <h1>{title}</h1>
          {(film || (loaded && !remote)) && !over && (
            <p className="meta row">
              {duration > 0 && <span>{time(duration)}</span>}
              {loaded && !remote && height > 0 && <span>{height}p</span>}
              {film && <span>{size(film.bytes)}</span>}
              {loaded &&
                !remote &&
                seat !== 'pc' &&
                !different &&
                !playing &&
                !testing &&
                !download.getting && (
                  <button onClick={pick}>
                    <FileVideo />
                    Change file
                  </button>
                )}
            </p>
          )}
          {hint && (
            <p role="status" className="hint">
              {hint}
            </p>
          )}
          {!over && !wide && state && (
            <>
              <CallInvite call={call} state={state} />
              {callBar}
            </>
          )}
          {next && <div className="block">{next}</div>}
          {!over && !remote && (
            <Getting download={download} watching={!!file.source} started={started} />
          )}
          {!over && state && (
            <div className="block">
              <h2>In the room</h2>
              <ul className="seats" aria-live="polite" aria-label="People in this room">
                {me && <PersonRow state={state} person={me} you />}
                {others.map((x) => (
                  <PersonRow key={x.id} state={state} person={x} you={false} />
                ))}
              </ul>
            </div>
          )}
          {!over && (
            <footer>
              <button onClick={() => openPanel('chat')} disabled={testing}>
                <ChatCircle weight={unreadChat ? 'fill' : 'regular'} />
                {unreadChat ? 'New message' : 'Chat'}
              </button>
              {extras && (
                <HoldMic disabled={!online || testing} active={setTalking}>
                  <Microphone />
                  Hold to talk
                </HoldMic>
              )}
              {call.allowed && call.phase === 'out' && !call.invited && (
                <button onClick={call.join} disabled={!online || testing}>
                  <Phone />
                  {call.others.length ? 'Join call' : 'Call'}
                </button>
              )}
              {host && (
                <button onClick={() => openPanel('surprises')} disabled={testing}>
                  <GiftIcon />
                  {planAlert ? 'Surprise skipped' : 'Surprises'}
                </button>
              )}
              <button onClick={() => openOptions(true)} disabled={testing}>
                <GearSix />
                Options
              </button>
            </footer>
          )}
          {slow && <p className="latency">Slow connection. Messages may arrive late.</p>}
        </div>
        {chatting && (
          <Chat
            me={room.me}
            nameOf={nameOf}
            entries={entries}
            notes={notes}
            gifts={room.gifts}
            gifs={gifs}
            online={online}
            extras={extras}
            quiet={quiet}
            draft={draft}
            setQuiet={room.setQuiet}
            send={room.send}
            retry={room.retry}
            discard={room.discard}
            react={react}
            loadGifs={loadGifs}
            close={closePanel}
          />
        )}
        {panel === 'surprises' && (
          <Planner
            items={plans}
            guests={guests}
            online={online}
            duration={duration}
            position={moviePosition}
            close={closePanel}
          />
        )}
        {options && (
          <Options
            subtitles={subtitles}
            remote={remote}
            watching={active && !remote}
            speed={c?.speed ?? 1}
            setSpeed={can ? (speed) => void command('speed', { speed }) : undefined}
            doubleTap={doubleTap}
            setDoubleTap={(v) => {
              localStorage.setItem('usflix-tap', v)
              setTap(v)
            }}
            resync={() => {
              p().resync()
              openOptions(false)
            }}
            float={canFloat ? openSmallWindow : undefined}
            leave={leaveRoom}
            close={() => openOptions(false)}
          >
            {state && <CallOptions call={call} state={state} volume={volume !== undefined} />}
          </Options>
        )}
      </section>
    </main>
  )
}
