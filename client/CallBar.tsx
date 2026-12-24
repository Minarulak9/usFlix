import { useEffect, useRef } from 'react'
import {
  CameraRotate,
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
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = video.current!
    v.srcObject = new MediaStream([track])
    void v.play().catch(() => {})
    return () => {
      v.srcObject = null
    }
  }, [track])
  return <video ref={video} className={mirror ? 'mirror' : ''} muted playsInline autoPlay />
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

export function CallBar({ call, state, id }: { call: CallState; state: State; id: string }) {
  if (call.phase === 'out')
    return call.problem ? (
      <div className="callProblem" role="alert">
        <p>{call.problem}</p>
        <button onClick={call.dismiss}>OK</button>
      </div>
    ) : null
  const joining = call.phase === 'joining',
    people = [...call.people].sort((a, b) => Number(a.id === id) - Number(b.id === id))
  return (
    <section className="call" aria-label="Call">
      {joining ? (
        <p role="status">Joining the call…</p>
      ) : (
        <ul className="tiles">
          {people.map((c) => {
            const person = state.people.find((p) => p.id === c.id)
            if (!person) return null
            const me = c.id === id,
              track = me ? call.camera : c.camera && call.cameras && !call.weak && call.picture(c.id)
            return (
              <li key={c.id} className={call.speaking.includes(c.id) ? 'speaking' : ''}>
                {track ? (
                  <Picture track={track} mirror={me && call.side === 'user'} />
                ) : (
                  <Avatar by={author(person)} />
                )}
                <span className="name">
                  {!(me ? call.mic : c.mic) && <MicrophoneSlash aria-label="Microphone off" />}
                  {me ? 'You' : person.name}
                </span>
                {me && call.camera && (
                  <button className="flip" aria-label="Switch camera" onClick={() => void call.flip()}>
                    <CameraRotate />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {!joining && !call.others.length && <p>Nobody else is in the call yet.</p>}
      {call.weak && <p role="status">Slow connection. Cameras are paused, voices go on.</p>}
      {call.problem && <p role="alert">{call.problem}</p>}
      <div className="callKeys">
        {!joining && (
          <>
            <button
              className={call.mic ? 'on' : ''}
              aria-busy={call.busy.includes('audio') || undefined}
              onClick={() => void call.turn('audio', !call.mic)}
            >
              {call.mic ? <Microphone weight="fill" /> : <MicrophoneSlash />}
              {call.mic ? 'Mute' : 'Unmute'}
            </button>
            <button
              className={call.camera ? 'on' : ''}
              aria-busy={call.busy.includes('video') || undefined}
              onClick={() => void call.turn('video', !call.camera)}
            >
              {call.camera ? <VideoCamera weight="fill" /> : <VideoCameraSlash />}
              {call.camera ? 'Stop camera' : 'Start camera'}
            </button>
            <button aria-pressed={call.deaf} onClick={() => call.setDeaf(!call.deaf)}>
              {call.deaf ? <SpeakerSlash /> : <SpeakerHigh />}
              {call.deaf ? 'Hear call' : 'Silence call'}
            </button>
          </>
        )}
        <button className="leave" onClick={call.leave}>
          <PhoneX weight="fill" />
          {joining ? 'Cancel' : 'Leave call'}
        </button>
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
