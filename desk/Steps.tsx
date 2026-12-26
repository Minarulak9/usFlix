import { Check } from '@phosphor-icons/react'
import type { DeskView } from '../shared/desk'
import { unready, viewers, watching } from '../shared/room'
import { KeyForm } from './Invite'
import { Button } from './parts'
import { movieOf, stateOf } from './room'
import { called, names } from './words'

const titles = ['Connect ngrok', 'Choose a movie', 'Open the room', 'Invite friends', 'Start']
// The part of the page where each step happens.
const places = ['invite', 'movie', 'invite', 'invite', 'start']

// The first step that is not done yet, counted from zero.
export function stepOf(view: DeskView) {
  const s = stateOf(view)
  if (!view.key && !view.remote) return 0
  if (!view.film && !movieOf(view)) return 1
  if (!view.remote && !watching(s).length) return 2
  return viewers(s).length ? 4 : 3
}
function advice(view: DeskView, step: number) {
  const s = stateOf(view),
    late = names(unready(s).map(called))
  if (step === 0) return 'Your friends cannot join before this is done. You do it only once.'
  if (step === 1) return 'Pick the movie file on this PC. An MP4 works best.'
  if (step === 2)
    return view.running
      ? 'Your room is opening. This takes a few seconds.'
      : 'Click “Open the room” to get a link and a PIN for your friends.'
  if (step === 3)
    return 'Click “Copy invitation” and send it to your friends. They appear here when they join.'
  if (!watching(s).length)
    return 'Wait until somebody is ready.' + (late && ' Getting ready: ' + late + '.')
  return late
    ? 'You can start now, or wait for ' + late + '.'
    : 'Everybody is ready. Click the start button when you like.'
}

export function Steps({ view, setUp }: { view: DeskView; setUp?: () => void }) {
  const now = stepOf(view)
  function show(step: number) {
    if (step === 0 && !view.key && setUp) return setUp()
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    document
      .getElementById(places[step])
      ?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' })
  }
  return (
    <nav className="steps" aria-label="Steps to your movie night">
      <ol>
        {titles.map((title, i) => {
          const done = i < now && !(i === 0 && !view.key)
          return (
            <li key={title} className={i === now ? 'now' : done ? 'done' : ''}>
              <button
                className="plain"
                disabled={i > now}
                aria-current={i === now ? 'step' : undefined}
                aria-label={'Step ' + (i + 1) + ': ' + title + (done ? ', done' : '')}
                onClick={() => show(i)}
              >
                <i>{done ? <Check weight="bold" /> : i + 1}</i>
                <span>{title}</span>
              </button>
            </li>
          )
        })}
      </ol>
      <p role="status">{advice(view, now)}</p>
    </nav>
  )
}

// The very first thing on a new PC. Nothing else competes with it.
export function SetUp({ later }: { later: () => void }) {
  return (
    <section className="setUp" aria-labelledby="setUp">
      <h1 id="setUp">First, connect ngrok</h1>
      <p>
        ngrok is a free service that gives your room a link your friends can open. You do this only once,
        and it takes about two minutes.
      </p>
      <KeyForm />
      <div className="later">
        <Button look="plain" run={later}>
          Do this later
        </Button>
        <p className="hint">You can look around, but friends cannot join yet.</p>
      </div>
    </section>
  )
}
