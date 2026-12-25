import type { CSSProperties } from 'react'
import { CheckCircle, DownloadSimple, FilmSlate, Pause, Play, Trash } from '@phosphor-icons/react'
import type { Getting as State } from './download/download'
import type { useDownload } from './download/useDownload'

export const size = (bytes: number) =>
  bytes >= 1e9 ? (bytes / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(bytes / 1e6)) + ' MB'
const minutes = (seconds: number) =>
  seconds < 60 ? 'less than a minute' : 'about ' + Math.round(seconds / 60) + ' min'

// Whether the rest arrives faster than the movie needs it.
function advice({ stored, size, speed, duration }: State) {
  if (!speed || stored >= size) return ''
  const wait = (size - stored) / speed - duration * 0.9
  return wait > 20
    ? 'This connection is slower than the movie. It would stop again and again. Wait ' +
        minutes(wait) +
        ' before you start.'
    : 'Fast enough to watch now.'
}
function words(g: State) {
  const done = size(g.stored) + ' of ' + size(g.size)
  switch (g.phase) {
    case 'opening':
      return 'Preparing the download…'
    case 'queued':
      return g.place < 2
        ? 'You are next. The download starts by itself.'
        : 'Number ' + g.place + ' in the queue. The download starts by itself.'
    case 'connecting':
      return 'Connecting to the host’s PC…'
    case 'preparing':
      return 'Getting the start of the movie…'
    case 'downloading':
      return g.speed ? done + ', ' + minutes((g.size - g.stored) / g.speed) + ' left' : done
    case 'checking':
      return 'Everything arrived. Checking it…'
    case 'complete':
      return g.problem || size(g.size) + ' on this device.'
    case 'paused':
      return 'Download paused at ' + done + '.'
    case 'lost':
      return 'The download was interrupted. Trying again…'
    case 'unreachable':
      return 'This device cannot reach the host’s PC directly. Being on the same Wi-Fi usually helps. You can also use your own copy of the file.'
    case 'stopped':
      return 'The host stopped sending the movie.'
    case 'failed':
      return g.problem
  }
}
const titles: Partial<Record<State['phase'], string>> = {
  queued: 'Waiting for your turn',
  downloading: 'Your movie is on its way',
  checking: 'Almost there',
  paused: 'Taking a break',
}

// The heart fills up as the movie arrives. The number for screen readers is in the progress bar.
function Heart({ percent, flows }: { percent: number; flows: boolean }) {
  return (
    <div
      className={'heart' + (flows ? ' flows' : '')}
      style={{ '--full': percent / 100 } as CSSProperties}
      aria-hidden="true"
    >
      <span className="frames">
        <span />
        <span />
        <span />
      </span>
      <span className="inside">
        <span className="liquid">
          <span />
          <span />
        </span>
      </span>
      <svg viewBox="0 0 128 128" fill="none">
        <path d="M64 112 16 64C-16 24 36-4 64 28 92-4 144 24 112 64Z" />
      </svg>
      <b>{percent}%</b>
    </div>
  )
}

export function Getting({
  download,
  watching,
  started,
}: {
  download: ReturnType<typeof useDownload>
  // The movie plays already while the rest arrives.
  watching: boolean
  started: boolean
}) {
  const g = download.getting
  if (!g) return null
  const failed = ['unreachable', 'stopped', 'failed'].includes(g.phase),
    going = ['queued', 'connecting', 'preparing', 'downloading', 'lost'].includes(g.phase),
    percent = Math.floor((100 * g.stored) / g.size),
    complete = g.phase === 'complete',
    // Next to a playing movie a thin bar is enough, and it leaves the phone its strength.
    heart = !failed && !complete && !watching
  return (
    <section className={'block getting ' + g.phase} aria-label="Movie download">
      <div className="arriving">
        {heart && (
          <Heart percent={percent} flows={g.phase === 'downloading' || g.phase === 'preparing'} />
        )}
        {complete && !g.problem && <CheckCircle weight="fill" />}
        <div>
          {complete && !g.problem && <b>Downloaded and checked</b>}
          {!failed && !complete && titles[g.phase] && <b>{titles[g.phase]}</b>}
          <p className={failed ? 'bad' : ''} role={failed ? 'alert' : undefined}>
            {words(g)}
          </p>
          {g.phase === 'downloading' && !watching && (
            <p>It opens by itself once all of it is here. Keep this page open.</p>
          )}
          {g.phase === 'downloading' && !started && watching && <p>{advice(g)}</p>}
        </div>
      </div>
      {!failed && !complete && (
        <progress className={heart ? 'sr-only' : ''} max={100} value={percent} aria-label="Downloaded">
          {percent}%
        </progress>
      )}
      <div className="does">
        {g.phase === 'downloading' && g.early && !watching && (
          <button className="second whole" onClick={download.watchNow} title={advice(g)}>
            <FilmSlate />
            Watch while it downloads
          </button>
        )}
        {going && (
          <button className="second" onClick={download.pause}>
            <Pause />
            Pause download
          </button>
        )}
        {g.phase === 'paused' && (
          <button className="second" onClick={download.resume}>
            <Play weight="fill" />
            Go on
          </button>
        )}
        {complete && (
          <button className="second" onClick={() => void download.save()}>
            <DownloadSimple />
            Save a copy
          </button>
        )}
        {(going || g.phase === 'paused') && !started && (
          <button className="second quiet" onClick={() => void download.remove()}>
            <Trash />
            Cancel and delete
          </button>
        )}
        {complete && !started && (
          <button className="second quiet" onClick={() => void download.remove()}>
            <Trash />
            Delete from this device
          </button>
        )}
      </div>
    </section>
  )
}
