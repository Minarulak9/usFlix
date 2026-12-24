import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowClockwise,
  Camera,
  CameraSlash,
  DownloadSimple,
  FastForward,
  FilmStrip,
  HardDrives,
  Microphone,
  MicrophoneSlash,
  PhoneCall,
  PhoneDisconnect,
  Play,
  Rewind,
  Stop,
} from '@phosphor-icons/react'
import { Call } from './call.ts'
import { mediaKind, MediaKind } from './progressive.ts'
import { Store } from './store.ts'
import { Facts, megabytes, say, useAction, Verdict, type StepProps } from './ui.tsx'
import type { Watch } from './watch.ts'

const yes = (v: unknown) => (v ? 'Yes' : 'No')
type VideoRef = RefObject<HTMLVideoElement | null>

export async function capabilities() {
  const test = document.createElement('video'),
    storage = await navigator.storage?.estimate?.().catch(() => undefined),
    ask = (name: string) =>
      navigator.permissions
        ?.query({ name: name as PermissionName })
        .then((p) => p.state)
        .catch(() => 'unknown')
  return {
    secure: isSecureContext,
    direct: 'RTCPeerConnection' in window,
    storage: !!navigator.storage?.getDirectory,
    freeBytes: storage ? (storage.quota ?? 0) - (storage.usage ?? 0) : 0,
    whileDownloading: mediaKind,
    h264: !!MediaKind?.isTypeSupported('video/mp4; codecs="avc1.640028"'),
    aac: !!MediaKind?.isTypeSupported('audio/mp4; codecs="mp4a.40.2"'),
    file: test.canPlayType('video/mp4; codecs="avc1.640028,mp4a.40.2"') || 'no',
    // Browsers hide local addresses until one of these is allowed, which can change the result.
    microphone: (await ask('microphone')) ?? 'unknown',
    camera: (await ask('camera')) ?? 'unknown',
  }
}
export function Device({ outcome, finish }: StepProps) {
  const [facts, setFacts] = useState<Awaited<ReturnType<typeof capabilities>>>()
  useEffect(() => {
    void capabilities().then((f) => {
      setFacts(f)
      finish({ status: f.secure && f.direct && f.storage && f.h264 && f.aac ? 'passed' : 'failed', facts: f })
    })
  }, [])
  return (
    <>
      <p>Checked by itself. Nothing was turned on.</p>
      {facts && (
        <Facts
          items={[
            ['Secure page', yes(facts.secure)],
            ['Direct connections', yes(facts.direct)],
            ['Private storage', facts.storage ? megabytes(facts.freeBytes) + ' allowed' : 'No'],
            ['Play while downloading', facts.whileDownloading === 'none' ? 'No' : 'Yes'],
            ['H.264 picture, AAC sound', yes(facts.h264 && facts.aac)],
          ]}
        />
      )}
      {outcome?.status === 'failed' && <p role="alert">Some parts are missing here. The other steps show what still works.</p>}
    </>
  )
}

export function LocalFile({ video, take, finish }: StepProps & { video: VideoRef; take: () => void }) {
  const { busy, error, run } = useAction(),
    [chosen, setChosen] = useState<{ bytes: number; url: string }>()
  useEffect(() => () => void (chosen && URL.revokeObjectURL(chosen.url)), [chosen])
  const choose = (file?: File) =>
    file &&
    run(async () => {
      take()
      const v = video.current!
      const url = URL.createObjectURL(file)
      setChosen({ bytes: file.size, url })
      v.src = url
      try {
        await v.play()
      } catch (err: any) {
        if (err?.name !== 'NotAllowedError') throw Error('This device cannot play that file.')
      }
    })
  return (
    <>
      <p>Choose a movie that is already on this device. It stays here and is not uploaded.</p>
      <label className="second pick">
        <FilmStrip />
        {chosen ? 'Choose another movie' : 'Choose a movie'}
        <input type="file" accept="video/mp4,video/*" disabled={busy} onChange={(e) => void choose(e.target.files?.[0])} />
      </label>
      {error && <p role="alert">{error}</p>}
      {chosen && !error && (
        <Verdict
          question="Do you see the picture and hear the sound?"
          yes="Yes, both work"
          no="Something is missing"
          answer={(ok) => {
            const v = video.current!
            v.pause()
            finish({
              status: ok ? 'passed' : 'failed',
              facts: { bytes: chosen.bytes, seconds: Math.round(v.duration), height: v.videoHeight },
            })
          }}
        />
      )}
    </>
  )
}

export function Storage({ outcome, finish }: StepProps) {
  const { busy, error, run } = useAction()
  const test = () =>
    run(async () => {
      const store = new Store()
      try {
        const speed = await store.ask('storage', 64)
        finish({ status: 'passed', facts: { writeMBs: speed.write, readMBs: speed.read } })
      } catch (err) {
        finish({ status: 'failed', facts: { error: (err as Error).name } })
        throw err
      } finally {
        store.stop()
      }
    })
  return (
    <>
      <p>Writes 64 MB in mixed order, reads it back, compares it and deletes it.</p>
      {outcome?.status === 'passed' && (
        <Facts
          items={[
            ['Writing', String(outcome.facts.writeMBs) + ' MB per second'],
            ['Reading', String(outcome.facts.readMBs) + ' MB per second'],
          ]}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <button className={outcome ? 'second' : 'main'} disabled={busy} onClick={test}>
        <HardDrives weight="fill" />
        {busy ? 'Testing…' : outcome ? 'Test again' : 'Test storage'}
      </button>
    </>
  )
}

const phases: Record<Watch['phase'], string> = {
  idle: '',
  connecting: 'Checking the direct connection…',
  preparing: 'Getting the first scene…',
  playing: 'Playing while it downloads',
  verifying: 'Comparing every byte with the original…',
  complete: 'Complete and identical to the original',
  lost: 'The connection was lost. What arrived is kept.',
  unreachable:
    'This device cannot reach the PC directly on this network. UsFlix would offer your own copy of the movie instead.',
  failed: '',
}
export function WatchStep({ watch, finish }: StepProps & { watch: Watch }) {
  const { busy, error, run } = useAction(),
    { phase, facts } = watch,
    p = watch.progress,
    part = p.size ? p.stored / p.size : 0,
    running = phase === 'preparing' || phase === 'playing'
  useEffect(() => {
    if (phase === 'unreachable' || phase === 'failed') finish({ status: 'failed', facts: watch.report() })
  }, [phase])
  return (
    <>
      {phase === 'idle' && (
        <p>
          The movie comes straight from the PC and starts before it is complete. The two devices see each other’s
          network address.
        </p>
      )}
      {phase !== 'idle' && (
        <p role="status" className={phase === 'complete' ? 'good' : ''}>
          {watch.problem || phases[phase]}
        </p>
      )}
      {p.size > 0 && (
        <>
          <div
            className="meter"
            role="progressbar"
            aria-label="Downloaded"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.floor(part * 100)}
          >
            <span style={{ transform: 'scaleX(' + part + ')' }} />
          </div>
          <p className="amount">
            <span>
              {megabytes(p.stored)} of {megabytes(p.size)}
            </span>
            <span>{running && p.speed ? megabytes(p.speed) + ' per second' : ''}</span>
          </p>
        </>
      )}
      {facts.firstFrameMs !== undefined && (
        <Facts
          items={[
            ['Connected in', (facts.setupMs / 1000).toFixed(1) + ' s'],
            ['First picture after', (facts.firstFrameMs / 1000).toFixed(1) + ' s'],
            ['Arrived by then', megabytes(facts.bytesAtFirstFrame!)],
            ...(facts.aheadMs !== undefined ? [['Jump ahead took', (facts.aheadMs / 1000).toFixed(1) + ' s'] as [string, string]] : []),
            ...(facts.backMs !== undefined ? [['Jump back took', (facts.backMs / 1000).toFixed(1) + ' s'] as [string, string]] : []),
          ]}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {(phase === 'playing' || phase === 'complete') && (
        <div className="pair">
          <button className="second" disabled={busy} onClick={() => run(() => watch.jump('back'))}>
            <Rewind weight="fill" />
            Jump back
          </button>
          <button className="second" disabled={busy} onClick={() => run(() => watch.jump('ahead'))}>
            <FastForward weight="fill" />
            Jump ahead
          </button>
        </div>
      )}
      {['idle', 'unreachable', 'failed'].includes(phase) && (
        <button className="main" disabled={busy} onClick={() => run(() => watch.start())}>
          <Play weight="fill" />
          {phase === 'idle' ? 'Start the movie' : 'Try again'}
        </button>
      )}
      {phase === 'lost' && (
        <button className="main" disabled={busy} onClick={() => run(() => watch.resume())}>
          <ArrowClockwise />
          Continue
        </button>
      )}
      {phase === 'complete' && (
        <button className="second" disabled={busy} onClick={() => run(() => watch.save())}>
          <DownloadSimple />
          Save a copy
        </button>
      )}
      {(running || phase === 'connecting') && (
        <button className="second" onClick={() => watch.stop()}>
          <Stop weight="fill" />
          Stop and delete
        </button>
      )}
      {(phase === 'playing' || phase === 'complete') && (
        <Verdict
          question="Do the picture and sound stay together, also after a jump?"
          yes="Yes, it plays well"
          no="Something is wrong"
          answer={(ok) => finish({ status: ok ? 'passed' : 'failed', facts: watch.report() })}
        />
      )}
    </>
  )
}

export function Away({ watch, video, outcome, finish }: StepProps & { watch: Watch; video: VideoRef }) {
  const [trip, setTrip] = useState<Record<string, unknown>>()
  useEffect(() => {
    let left = 0,
      stored = 0
    const change = () => {
      const v = video.current!
      if (document.hidden) {
        left = Date.now()
        stored = watch.progress.stored
      } else if (left)
        setTimeout(
          () =>
            setTrip({
              seconds: Math.round((Date.now() - left - 1500) / 1000),
              connection: watch.phase === 'lost' ? 'lost' : 'kept',
              storedMeanwhile: watch.progress.stored - stored,
              pausedByDevice: v.paused,
              kind: watch.phase,
            }),
          1500,
        )
    }
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [])
  return (
    <>
      <p>
        Start the movie in step 4. Then lock the screen or open another app for about 20 seconds, and come back here.
      </p>
      {trip && (
        <>
          <Facts
            items={[
              ['Away for', String(trip.seconds) + ' s'],
              ['Direct connection', trip.connection === 'lost' ? 'Lost, tap Continue in step 4' : 'Kept'],
              ['Movie', trip.pausedByDevice ? 'Paused by the device' : 'Kept playing'],
            ]}
          />
          {!outcome && (
            <Verdict
              question="Press Play, and Continue in step 4 if it is shown. Does the movie go on from the same place?"
              yes="Yes, it goes on"
              no="It does not"
              answer={(ok) => finish({ status: ok ? 'passed' : 'failed', facts: trip })}
            />
          )}
        </>
      )}
    </>
  )
}

export function Practice({ watch, video, finish }: StepProps & { watch: Watch; video: VideoRef }) {
  const [, redraw] = useState(0),
    call = useRef<Call>(undefined),
    seen = useRef({ stalls: 0, joinedAt: 0, movieAt: 0, wasPlaying: false }),
    box = useRef<HTMLVideoElement>(null),
    { busy, error, run, setError } = useAction()
  const state = call.current?.state,
    mic = !!call.current?.on('audio'),
    camera = !!call.current?.on('video')
  useEffect(() => () => call.current?.leave(), [])
  useEffect(() => {
    const v = box.current
    if (v && call.current && v.srcObject !== call.current.returned) v.srcObject = call.current.returned
    if (v && state === 'joined') v.play().catch(() => {})
  })
  useEffect(() => {
    const v = video.current!,
      count = () => state === 'joined' && seen.current.stalls++
    v.addEventListener('waiting', count)
    return () => v.removeEventListener('waiting', count)
  }, [state])
  const join = () =>
    run(async () => {
      const v = video.current!
      seen.current = { stalls: 0, joinedAt: Date.now(), movieAt: v.currentTime, wasPlaying: !v.paused }
      const mine = new Call(() => call.current === mine && redraw((n) => n + 1))
      call.current = mine
      await mine.join()
    })
  const change = (kind: 'audio' | 'video', on: boolean) =>
    run(async () => {
      const v = video.current!,
        playing = !v.paused
      await (on ? call.current!.turnOn(kind) : call.current!.turnOff(kind))
      // Some phones pause the movie when capture begins. Say so instead of hiding it.
      setTimeout(() => playing && v.paused && setError('The device paused the movie. Press Play to go on.'), 800)
    })
  async function answer(ok: boolean) {
    const c = call.current!,
      v = video.current!,
      { stalls, joinedAt, movieAt, wasPlaying } = seen.current
    const facts = {
      ...(await c.received()),
      route: c.route,
      used: { microphone: mic, camera },
      transfer: watch.phase,
      movie: wasPlaying ? { playedSeconds: v.currentTime - movieAt, passedSeconds: (Date.now() - joinedAt) / 1000, stalls } : 'not playing',
    }
    c.leave()
    finish({ status: ok ? 'passed' : 'failed', facts })
  }
  return (
    <>
      <p>
        The PC sends your own voice and picture back to you. Use headphones. Nothing is recorded, and both stay off until
        you turn them on.
      </p>
      {state === 'connecting' && <p role="status">Joining…</p>}
      {state === 'unreachable' && <p role="alert">Calls cannot connect directly on this network. The movie is not affected.</p>}
      {error && <p role="alert">{error}</p>}
      <video ref={box} className="echo" playsInline hidden={state !== 'joined' || !camera} aria-label="Your returned picture" />
      {state === 'joined' ? (
        <>
          <div className="pair">
            <button className="second" aria-pressed={mic} disabled={busy} onClick={() => change('audio', !mic)}>
              {mic ? <Microphone weight="fill" /> : <MicrophoneSlash />}
              {mic ? 'Mute' : 'Turn on microphone'}
            </button>
            <button className="second" aria-pressed={camera} disabled={busy} onClick={() => change('video', !camera)}>
              {camera ? <Camera weight="fill" /> : <CameraSlash />}
              {camera ? 'Turn off camera' : 'Turn on camera'}
            </button>
          </div>
          <button className="second" onClick={() => call.current!.leave()}>
            <PhoneDisconnect weight="fill" />
            Leave call
          </button>
          {(mic || camera) && (
            <Verdict
              question="Does your voice or picture come back while the movie goes on?"
              yes="Yes, it works"
              no="Something is wrong"
              answer={(ok) => void answer(ok).catch((err) => setError(say(err)))}
            />
          )}
        </>
      ) : (
        <button className="main" disabled={busy || state === 'connecting'} onClick={join}>
          <PhoneCall weight="fill" />
          Join practice call
        </button>
      )}
    </>
  )
}
