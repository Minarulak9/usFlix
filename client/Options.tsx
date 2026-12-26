import { useState, type ReactNode } from 'react'
import { ArrowsClockwise, Info, Minus, PictureInPicture, Plus, SignOut } from '@phosphor-icons/react'
import { speeds } from '../shared/room'
import { About } from './About'
import { Sheet } from './Screen'
import type { Subtitles } from './subtitles'

export type DoubleTap = 'heart' | 'skip'
export function Options({
  subtitles,
  remote,
  watching,
  speed,
  setSpeed,
  doubleTap,
  setDoubleTap,
  resync,
  float,
  leave,
  close,
  children,
}: {
  subtitles: Subtitles
  remote: boolean
  watching: boolean
  speed: number
  // Missing for people who may not control the movie.
  setSpeed?: (n: number) => void
  doubleTap: DoubleTap
  setDoubleTap: (v: DoubleTap) => void
  resync: () => void
  float?: () => void
  leave: () => void
  close: () => void
  children?: ReactNode
}) {
  const [page, open] = useState<'' | 'leave' | 'about'>('')
  if (page === 'about')
    return (
      <Sheet title="About UsFlix" closeLabel="Close" close={close}>
        <About />
      </Sheet>
    )
  if (page === 'leave')
    return (
      <Sheet key="leave" title="Leave the room?" closeLabel="Close" close={close}>
        <p className="sub">The others can go on watching. To come back you need the invitation again.</p>
        <button className="main" onClick={leave}>
          Leave room
        </button>
        <button className="second" onClick={() => open('')}>
          Stay
        </button>
      </Sheet>
    )
  return (
    <Sheet className="options" title="Options" closeLabel="Close options" close={close}>
      {children}
      {!remote && (
        <section>
          <h3>Subtitles</h3>
          <p>Only on this device. Choose an SRT or VTT file.</p>
          {subtitles.name && (
            <>
              <label className="row check">
                <input
                  type="checkbox"
                  checked={subtitles.on}
                  onChange={(e) => subtitles.turn(e.target.checked)}
                />
                <span>{subtitles.name}</span>
              </label>
              <div className="row stepper">
                <span>
                  {subtitles.delay
                    ? Math.abs(subtitles.delay) + ' s ' + (subtitles.delay > 0 ? 'later' : 'earlier')
                    : 'On time'}
                </span>
                <button aria-label="Subtitles earlier" onClick={() => subtitles.shift(-0.5)}>
                  <Minus />
                </button>
                <button aria-label="Subtitles later" onClick={() => subtitles.shift(0.5)}>
                  <Plus />
                </button>
              </div>
            </>
          )}
          {subtitles.problem && <p role="alert">{subtitles.problem}</p>}
          <label className="second">
            {subtitles.name ? 'Choose other subtitles' : 'Choose subtitles'}
            <input
              type="file"
              accept=".srt,.vtt,text/vtt,application/x-subrip"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void subtitles.open(f)
              }}
            />
          </label>
        </section>
      )}
      {setSpeed && (
        <section>
          <h3>Speed for everyone</h3>
          <div className="choices" role="group" aria-label="Speed for everyone">
            {speeds.map((n) => (
              <button key={n} aria-pressed={speed === n} onClick={() => setSpeed(n)}>
                {n}×
              </button>
            ))}
          </div>
        </section>
      )}
      {!remote && (
        <section>
          <h3>Double tap on the movie</h3>
          <div className="choices" role="group" aria-label="Double tap on the movie">
            <button aria-pressed={doubleTap === 'heart'} onClick={() => setDoubleTap('heart')}>
              Sends a heart
            </button>
            <button aria-pressed={doubleTap === 'skip'} onClick={() => setDoubleTap('skip')}>
              Skips 10 seconds
            </button>
          </div>
        </section>
      )}
      <section className="actions">
        <h3>This device</h3>
        {watching && (
          <button onClick={resync}>
            <ArrowsClockwise />
            Sync this device again
          </button>
        )}
        {float && (
          <button onClick={float}>
            <PictureInPicture />
            Small window
          </button>
        )}
        <button onClick={() => open('about')}>
          <Info />
          About UsFlix
        </button>
      </section>
      <button className="second leave" onClick={() => open('leave')}>
        <SignOut />
        Leave room
      </button>
    </Sheet>
  )
}
