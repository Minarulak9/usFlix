import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowsInSimple,
  ArrowsOutSimple,
  CameraRotate,
  DotsSixVertical,
  Eye,
  EyeSlash,
  Microphone,
  MicrophoneSlash,
  Phone,
  PhoneX,
  SpeakerHigh,
  SpeakerSlash,
  VideoCamera,
  VideoCameraSlash,
} from '@phosphor-icons/react'
import type { State } from '../shared/room'
import type { CallState } from './call/useCall'
import { author, Avatar, list } from './people'

function Picture({ track, mirror }: { track: MediaStreamTrack; mirror?: boolean }) {
  const video = useRef<HTMLVideoElement>(null),
    // A phone held upright sends a tall picture. In a wide view it is shown whole, not cut.
    [tall, setTall] = useState(false)
  useEffect(() => {
    const v = video.current!,
      size = () => setTall(v.videoHeight > v.videoWidth)
    v.addEventListener('resize', size)
    v.srcObject = new MediaStream([track])
    void v.play().catch(() => {})
    return () => {
      v.removeEventListener('resize', size)
      v.srcObject = null
    }
  }, [track])
  const look = (mirror ? 'mirror ' : '') + (tall ? 'tall' : 'flat')
  return <video ref={video} className={look} muted playsInline autoPlay />
}

// Somebody else is talking already. Nothing is connected until this person joins.
export function CallInvite({ call, state }: { call: CallState; state: State }) {
  if (!call.invited) return null
  const names = call.others.map((c) => state.people.find((p) => p.id === c.id)?.name ?? '')
  return (
    <div className="callInvite" role="status">
      <p>
        {list(names.filter(Boolean))} {names.length > 1 ? 'are' : 'is'} in a call.
        <small>You join with your microphone and camera off.</small>
      </p>
      <div className="row">
        <button className="main" onClick={call.join}>
          <Phone weight="fill" />
          Join call
        </button>
        <button onClick={call.decline}>Not now</button>
      </div>
    </div>
  )
}

type Icon = typeof Microphone
function Key({
  icon: Shape,
  word,
  look,
  busy,
  pressed,
  press,
}: {
  icon: Icon
  word: string
  look?: 'on' | 'leave'
  busy?: boolean
  pressed?: boolean
  press: () => void
}) {
  return (
    <button
      className={look}
      aria-label={word}
      title={word}
      aria-busy={busy || undefined}
      aria-pressed={pressed}
      onClick={press}
    >
      <span className="disc">
        <Shape weight="fill" />
      </span>
      <span className="word">{word}</span>
    </button>
  )
}
// How many faces fit next to each other when the call fills the screen.
const upright = (n: number) => (n < 3 ? 1 : 2),
  sideways = (n: number) => (n < 4 ? n : n === 4 ? 2 : n < 7 ? 3 : 4)

export function CallBar({
  call,
  state,
  id,
  big,
  resize,
  movie,
}: {
  call: CallState
  state: State
  id: string
  // Fills the whole screen.
  big: boolean
  resize: (big: boolean) => void
  // What the movie does meanwhile, for the full view.
  movie: string
}) {
  if (call.phase === 'out')
    return call.problem ? (
      <div className="callProblem" role="alert">
        <p>{call.problem}</p>
        <button onClick={call.dismiss}>OK</button>
      </div>
    ) : null
  const joining = call.phase === 'joining',
    people = [...call.people]
      .sort((a, b) => Number(a.id === id) - Number(b.id === id))
      .filter((c) => c.id !== id || !call.hidden),
    faces = Math.max(1, call.others.length)
  return (
    <section
      className={'call' + (big ? ' big' : '')}
      aria-label="Call"
      style={{ '--upright': upright(faces), '--sideways': sideways(faces) } as CSSProperties}
    >
      {joining ? (
        <p role="status">Joining the call…</p>
      ) : (
        <>
          <div className="callTop">
            <span className="callTitle">
              <DotsSixVertical className="grip" weight="bold" />
              Call
              <small>{call.people.length}</small>
              {big && movie && <em>{movie}</em>}
            </span>
            <button
              aria-label={call.hidden ? 'Show my view' : 'Hide my view'}
              title={call.hidden ? 'Show my view' : 'Hide my view'}
              onClick={() => call.setHidden(!call.hidden)}
            >
              {call.hidden ? <EyeSlash /> : <Eye />}
            </button>
            <button
              aria-label={big ? 'Minimize call' : 'Full screen call'}
              title={big ? 'Minimize call' : 'Full screen call'}
              onClick={() => resize(!big)}
            >
              {big ? <ArrowsInSimple weight="bold" /> : <ArrowsOutSimple weight="bold" />}
            </button>
          </div>
          <ul className={'tiles' + (people.length === 1 ? ' single' : people.length > 2 ? ' many' : '')}>
            {people.map((c) => {
              const person = state.people.find((p) => p.id === c.id)
              if (!person) return null
              const me = c.id === id,
                track = me ? call.camera : c.camera && call.cameras && !call.weak && call.picture(c.id)
              return (
                <li
                  key={c.id}
                  className={
                    (call.speaking.includes(c.id) ? 'speaking' : '') +
                    (me && call.others.length ? ' self' : '')
                  }
                  style={{ viewTransitionName: 'face-' + c.id.replace(/\W/g, '') }}
                >
                  {track ? (
                    <Picture track={track} mirror={me && call.side === 'user'} />
                  ) : (
                    <Avatar by={author(person)} />
                  )}
                  <span className="name">
                    {!(me ? call.mic : c.mic) && (
                      <MicrophoneSlash weight="fill" aria-label="Microphone off" />
                    )}
                    <span>{me ? 'You' : person.name}</span>
                  </span>
                  {me && call.camera && (
                    <button className="flip" aria-label="Switch camera" onClick={() => void call.flip()}>
                      <CameraRotate weight="fill" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
      {!joining && !call.others.length && <p>Nobody else is in the call yet.</p>}
      {call.weak && <p role="status">Slow connection. Cameras are paused, voices go on.</p>}
      {call.problem && <p role="alert">{call.problem}</p>}
      <div className="callKeys">
        {!joining && (
          <>
            <Key
              icon={call.mic ? Microphone : MicrophoneSlash}
              word={call.mic ? 'Mute' : 'Unmute'}
              look={call.mic ? 'on' : undefined}
              busy={call.busy.includes('audio')}
              press={() => void call.turn('audio', !call.mic)}
            />
            <Key
              icon={call.camera ? VideoCamera : VideoCameraSlash}
              word={call.camera ? 'Stop camera' : 'Start camera'}
              look={call.camera ? 'on' : undefined}
              busy={call.busy.includes('video')}
              press={() => void call.turn('video', !call.camera)}
            />
            <Key
              icon={call.deaf ? SpeakerSlash : SpeakerHigh}
              word={call.deaf ? 'Hear call' : 'Silence call'}
              pressed={call.deaf}
              press={() => call.setDeaf(!call.deaf)}
            />
          </>
        )}
        <Key icon={PhoneX} word={joining ? 'Cancel' : 'Leave call'} look="leave" press={call.leave} />
      </div>
    </section>
  )
}

// The rarely used half, inside the options.
export function CallOptions({
  call,
  state,
  volume,
}: {
  call: CallState
  state: State
  // Phones that leave the volume to their own buttons have no sliders.
  volume: boolean
}) {
  if (call.phase !== 'in') return null
  return (
    <section>
      <h3>Call</h3>
      <label className="row check">
        <input
          type="checkbox"
          checked={call.cameras}
          onChange={(e) => call.setCameras(e.target.checked)}
        />
        <span>Show other people’s cameras</span>
      </label>
      {volume && (
        <>
          <label className="row check">
            <input
              type="checkbox"
              checked={call.lowers}
              onChange={(e) => call.setLowers(e.target.checked)}
            />
            <span>Lower the movie while people talk</span>
          </label>
          {call.others.map((c) => (
            <label className="row voiceLevel" key={c.id}>
              <span>{state.people.find((p) => p.id === c.id)?.name}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={call.volumes[c.id] ?? 1}
                onChange={(e) => call.setVolume(c.id, Number(e.target.value))}
              />
            </label>
          ))}
        </>
      )}
    </section>
  )
}
