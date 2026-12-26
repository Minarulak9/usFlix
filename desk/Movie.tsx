import { useEffect, useRef, useState } from 'react'
import { ArrowsLeftRight, FilmSlate, PencilSimple, Trash, WarningCircle } from '@phosphor-icons/react'
import { time } from '../client/Screen'
import { neat } from '../shared/title'
import type { DeskFilm, DeskView } from '../shared/desk'
import { Button, Dialog } from './parts'
import { Start } from './Playback'
import { Share } from './Share'
import { act, ask, movieOf, post, say } from './room'
import { explain, facts, warning, when, type Preview } from './words'

// Choosing another movie resets the room, so it asks first once somebody would notice.
const inUse = (view: DeskView) => view.clock.started || view.people.some((p) => p.file)

export function useChoose(view: DeskView) {
  const [picking, setPicking] = useState(false),
    [typing, setTyping] = useState(false)
  async function pick() {
    if (!view.picker) return setTyping(true)
    setPicking(true)
    say('')
    const { ok, status, error } = await post('/film/pick')
    setPicking(false)
    // The file window did not work on this PC, for whatever reason.
    if (status === 501) setTyping(true)
    else if (!ok) say(explain(error))
  }
  return {
    picking,
    path: typing && <PathDialog close={() => setTyping(false)} />,
    choose: () =>
      movieOf(view) && inUse(view)
        ? ask(() => ({
            title: 'Change the movie?',
            text: 'The movie stops for everybody. Then each person has to choose the new file on their own device. Your place in this movie is saved.',
            yes: 'Change the movie',
            run: () => void pick(),
          }))
        : pick(),
  }
}
type Choose = ReturnType<typeof useChoose>

function PathDialog({ close }: { close: () => void }) {
  const [path, setPath] = useState(''),
    [problem, setProblem] = useState('')
  return (
    <Dialog title="Choose a movie" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (!path.trim()) return setProblem('Paste the path of the movie file first.')
          const { ok, error } = await post('/film/path', { path })
          if (ok) close()
          else setProblem(explain(error))
        }}
      >
        <p>
          The Windows file window is not available here. In File Explorer, right-click the movie, choose
          “Copy as path”, then paste it below.
        </p>
        <label className="field">
          Path of the movie file
          <input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            aria-describedby="pathProblem"
            aria-invalid={!!problem}
            spellCheck={false}
            autoFocus
          />
        </label>
        <p id="pathProblem" className="problem" role="alert">
          {problem}
        </p>
        <Button look="main" submit>
          Use this movie
        </Button>
      </form>
    </Dialog>
  )
}

const Waiting = () => <p role="status">Look for the Windows file window. It may be behind this one.</p>

export function EmptyMovie({ view, choose, picking }: { view: DeskView } & Omit<Choose, 'path'>) {
  return (
    <>
      <div className="stage art">
        <div className="over">
          <h1>What are we watching?</h1>
          {picking ? (
            <Waiting />
          ) : (
            <>
              <p>Choose the movie file on this PC. It stays where it is.</p>
              <Button look="main" run={choose}>
                <FilmSlate />
                Choose a movie
              </Button>
            </>
          )}
        </div>
      </div>
      {view.places.length > 0 && <Places view={view} choose={choose} />}
    </>
  )
}

function Places({ view, choose }: { view: DeskView; choose: () => unknown }) {
  return (
    <section aria-labelledby="places">
      <div className="heading">
        <h2 id="places">Continue watching</h2>
        <Button
          look="plain"
          run={() =>
            ask(() => ({
              title: 'Clear the whole list?',
              text: 'UsFlix forgets where you stopped in every movie. The movie files stay on your PC.',
              yes: 'Clear the list',
              run: () => act('/places/clear'),
            }))
          }
        >
          Clear list
        </Button>
      </div>
      <p className="hint">
        Choose the same file again, and UsFlix offers to continue where you stopped.
      </p>
      <ul className="rows">
        {view.places.map((p) => (
          <li key={p.id}>
            <div className="who">
              <b>{neat(p.title)}</b>
              <span>
                Stopped at {time(p.seconds)} of {time(p.duration)}, {when(p.updated)}
              </span>
              <progress max={p.duration} value={p.seconds} aria-hidden="true" />
            </div>
            <Button run={choose} label={'Choose this movie: ' + p.title}>
              Choose this movie
            </Button>
            <Button
              look="plain"
              label={'Remove ' + p.title + ' from the list'}
              run={() => act('/places/' + encodeURIComponent(p.id) + '/remove')}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Player({ film, found }: { film: DeskFilm; found: (p: Preview) => void }) {
  const measured = useRef(false)
  return (
    <figure>
      <div className="stage">
        <video
          controls
          preload="metadata"
          src={film.url}
          aria-label="Private preview of the movie"
          onError={() => found('error')}
          onLoadedMetadata={(e) => {
            const { duration, videoWidth } = e.currentTarget
            found(videoWidth ? '' : 'dark')
            if (film.duration || measured.current || !Number.isFinite(duration)) return
            measured.current = true
            void act('/film/measure', { version: film.version, duration })
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }
            if (!v.videoWidth || v.seeking || v.currentTime < 2) return
            if (
              v.webkitAudioDecodedByteCount === 0 &&
              v.played.length &&
              v.played.end(0) - v.played.start(0) > 2
            )
              found('silent')
          }}
        />
      </div>
      <figcaption>Private preview. Only you see and hear it.</figcaption>
    </figure>
  )
}

function Title({ view }: { view: DeskView }) {
  const film = view.film
  const [draft, setDraft] = useState<string>(),
    button = useRef<HTMLButtonElement>(null)
  // Another movie makes a half-typed title useless.
  useEffect(() => setDraft(undefined), [film?.version])
  if (!film)
    return (
      <div className="title">
        <h1>The movie on your own device</h1>
      </div>
    )
  if (draft === undefined)
    return (
      <div className="title">
        <h1>{film.title || film.suggested}</h1>
        <button
          ref={button}
          className="plain"
          aria-label="Edit title"
          title="Edit title"
          onClick={() => setDraft(film.title || film.suggested)}
        >
          <PencilSimple />
        </button>
      </div>
    )
  const done = () => {
    setDraft(undefined)
    setTimeout(() => button.current?.focus())
  }
  return (
    <form
      className="title"
      onKeyDown={(e) => e.key === 'Escape' && done()}
      onSubmit={async (e) => {
        e.preventDefault()
        if (await act('/film/title', { title: draft.trim() || film.suggested })) done()
      }}
    >
      <label className="field">
        Title that your friends see
        <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={100} autoFocus />
      </label>
      <Button submit>Save title</Button>
      <Button look="plain" run={done}>
        Cancel
      </Button>
    </form>
  )
}

export function Chosen({ view, choose, picking }: { view: DeskView } & Omit<Choose, 'path'>) {
  const { film, clock } = view
  const [preview, setPreview] = useState<Preview>('')
  useEffect(() => setPreview(''), [film?.version])
  const problem = film && warning(film, preview)
  const remove = () =>
    inUse(view)
      ? ask(() => ({
          title: 'Remove the movie?',
          text: 'The movie stops for everybody, and each person has to choose the next file on their own device. Your place is saved, and the file stays on your PC.',
          yes: 'Remove the movie',
          run: () => act('/film/remove'),
        }))
      : act('/film/remove')
  // Without a length the room cannot use the movie, and this one will never give it.
  const broken = !!film && !film.duration && (preview === 'error' || film.problem === 'damaged')
  return (
    <>
      <section className="movie panel" aria-label="Movie">
        <div className="movieTop">
          {film && !clock.started && <Player key={film.url} film={film} found={setPreview} />}
          <div className="movieInfo">
            <Title view={view} />
            <p className="facts">
              {film ? (
                <>
                  {film.duration > 0 && <span>{time(film.duration)}</span>}
                  {facts(film).map((text) => (
                    <span key={text}>{text}</span>
                  ))}
                </>
              ) : (
                'You chose it on your phone or in your own view, so there is no preview here.'
              )}
            </p>
            <div role="status">
              {problem && (
                <p className="problem">
                  <WarningCircle />
                  {problem}
                </p>
              )}
            </div>
            {picking && <Waiting />}
            <div className="actions">
              <Button run={choose}>
                <ArrowsLeftRight />
                {film ? 'Change movie' : 'Choose a movie here'}
              </Button>
              {film && (
                <Button look="plain" run={remove}>
                  <Trash />
                  Remove movie
                </Button>
              )}
            </div>
          </div>
        </div>
        {!clock.started && <Start view={view} broken={broken} />}
      </section>
      {film && film.duration > 0 && view.share.available ? (
        <Share view={view} film={film} />
      ) : (
        !clock.started && (
          <p className="hint">Send your friends the same file. They choose it on their phone.</p>
        )
      )}
    </>
  )
}
