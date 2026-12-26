import { useEffect, useRef, useState } from 'react'
import { ArrowClockwise, ArrowCounterClockwise, Coffee, Pause, Play } from '@phosphor-icons/react'
import { time } from '../client/Screen'
import type { DeskView } from '../shared/desk'
import { position, speeds, unready, watching, type Command } from '../shared/room'
import { Button } from './parts'
import { ask, command, movieOf, now, stateOf } from './room'
import { called, names, people } from './words'

function useTick(on: boolean, ms: number) {
  const [, draw] = useState(0)
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => draw((n) => n + 1), ms)
    return () => clearInterval(id)
  }, [on, ms])
}

export function Start({ view, broken }: { view: DeskView; broken: boolean }) {
  const s = stateOf(view),
    ready = watching(s),
    missing = names(unready(s).map(called))
  if (broken) return <p className="start">UsFlix cannot start this file. Choose another movie.</p>
  if (!s.film) return <p className="hint">Reading the movie. This takes a moment.</p>
  function start(action: 'play' | 'resume') {
    if (!missing) return command(action)
    ask((v) => {
      const s = stateOf(v),
        late = names(unready(s).map(called)),
        count = watching(s).length
      if (!count || v.clock.started) return null
      return {
        title: late ? 'Start without ' + late + '?' : 'Start the movie?',
        text: late
          ? `The movie starts for ${people(count)}. Whoever is missing can join in later.`
          : 'Everybody is ready now.',
        yes: late ? 'Start without them' : 'Start the movie',
        run: () => command(action, { partial: !!late }),
      }
    })
  }
  const together =
    missing && ready.length
      ? `Start with ${ready.length}, without ${missing.replace('people', 'others')}`
      : 'Start the movie'
  return (
    <section className="start" id="start" aria-label="Start the movie">
      <div className="actions">
        <Button look="main" disabled={!ready.length} run={() => start(view.resume ? 'resume' : 'play')}>
          <Play weight="fill" />
          {view.resume ? 'Continue at ' + time(view.resume) : together}
        </Button>
        {view.resume > 0 && (
          <Button disabled={!ready.length} run={() => start('play')}>
            Start from the beginning
          </Button>
        )}
      </div>
      <p className="hint" role="status">
        {!ready.length
          ? 'You can start as soon as somebody is ready.'
          : missing
            ? 'Still getting ready: ' + missing + '.'
            : ready.length === 1
              ? 'One person is ready.'
              : 'All ' + ready.length + ' people are ready.'}
      </p>
    </section>
  )
}

export function Playback({ view }: { view: DeskView }) {
  const { clock, reason } = view,
    film = movieOf(view),
    duration = film?.duration ?? 0,
    viewers = watching(stateOf(view)).length
  // Where the host wants to go, until the movie arrives there.
  const [aim, setAim] = useState<number>(),
    next = useRef<number>(undefined),
    sending = useRef(false),
    bar = useRef<HTMLInputElement>(null)
  useTick(clock.playing, 250)
  const at = Math.min(aim ?? position(clock, now()), duration),
    soon = clock.playing && now() < clock.at - 400,
    over = !clock.playing && duration > 0 && at >= duration - 0.05
  async function seek(to: number) {
    next.current = Math.max(0, Math.min(to, duration))
    setAim(next.current)
    // Quick presses add up. Each request needs the answer to the one before it.
    if (sending.current) return
    sending.current = true
    while (next.current !== undefined) {
      const pos: number = next.current
      next.current = undefined
      if (!(await command('seek', { pos }))) next.current = undefined
    }
    sending.current = false
    setAim(undefined)
  }
  const settle = () => void setTimeout(() => sending.current || setAim(undefined), 100)
  // React reports every movement of the slider. The browser's own event reports the final value.
  const drop = useRef(seek)
  drop.current = seek
  useEffect(() => {
    const el = bar.current!,
      moved = () => void drop.current(+el.value)
    el.addEventListener('change', moved)
    return () => el.removeEventListener('change', moved)
  }, [])
  const key = (action: Command['action'], more?: Partial<Command>) => () => command(action, more)
  return (
    <section className="stage art playback" aria-label="Playback for everybody">
      <div className="over">
        <p role="status">
          <b>
            {soon
              ? 'Starting for ' + people(viewers)
              : clock.playing
                ? 'Playing for ' + people(viewers)
                : over
                  ? 'The movie is over'
                  : 'Paused for everybody'}
          </b>
          {!clock.playing && !over && (
            <span>
              {viewers ? reason : 'Nobody is ready to watch. The movie waits until somebody is.'}
            </span>
          )}
        </p>
        <input
          ref={bar}
          type="range"
          aria-label="Movie position"
          aria-valuetext={time(at)}
          min={0}
          max={duration || 1}
          step={1}
          value={at}
          disabled={!viewers}
          style={{ '--done': (100 * at) / (duration || 1) + '%' } as object}
          onChange={(e) => setAim(+e.target.value)}
          // Letting go where the drag began gives no change event.
          onPointerUp={settle}
          onPointerCancel={settle}
          onBlur={settle}
        />
        <div className="times">
          <span>{time(at)}</span>
          <span>{time(duration)}</span>
        </div>
        <div className="keys">
          <Button
            look="plain"
            label="Back 10 seconds"
            disabled={!viewers}
            run={() => void seek(at - 10)}
          >
            <ArrowCounterClockwise />
            10 s
          </Button>
          {clock.playing ? (
            <Button look="main" run={key('pause')}>
              <Pause weight="fill" />
              Pause
            </Button>
          ) : (
            <Button look="main" disabled={!viewers} run={key('play')}>
              <Play weight="fill" />
              {over ? 'Play again' : 'Play'}
            </Button>
          )}
          <Button
            look="plain"
            label="Forward 10 seconds"
            disabled={!viewers}
            run={() => void seek(at + 10)}
          >
            <ArrowClockwise />
            10 s
          </Button>
          <span className="grow" />
          <Button look="plain" disabled={!clock.playing} run={key('break')}>
            <Coffee />
            Take a break
          </Button>
          <label className="speed">
            Speed
            <select
              value={clock.speed}
              onChange={(e) => void command('speed', { speed: +e.target.value })}
            >
              {speeds.map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </section>
  )
}
