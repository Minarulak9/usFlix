import { DownloadSimple, Pause, Play, Trash } from '@phosphor-icons/react'
import type { Getting as State } from './download/download'
import type { useDownload } from './download/useDownload'

export const size = (bytes: number) =>
  bytes >= 1e9 ? (bytes / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(bytes / 1e6)) + ' MB'
const minutes = (seconds: number) =>
  seconds < 60 ? 'less than a minute' : 'about ' + Math.round(seconds / 60) + ' min'

// Whether the rest arrives faster than the movie needs it.
function advice({ stored, size, speed, duration, whole }: State) {
  if (whole) return 'This browser plays the movie once all of it is here.'
  if (!speed || stored >= size) return ''
  const wait = (size - stored) / speed - duration * 0.9
  return wait > 20
    ? 'This connection is slower than the movie. Wait ' + minutes(wait) + ' before you start.'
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
      return 'Downloaded and checked. ' + size(g.size) + ' on this device.'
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
export function Getting({
  download,
  started,
}: {
  download: ReturnType<typeof useDownload>
  started: boolean
}) {
  const g = download.getting
  if (!g) return null
  const failed = ['unreachable', 'stopped', 'failed'].includes(g.phase),
    going = ['queued', 'connecting', 'preparing', 'downloading', 'lost'].includes(g.phase),
    percent = Math.floor((100 * g.stored) / g.size)
  return (
    <section className="getting" aria-label="Movie download">
      {!failed && g.phase !== 'complete' && (
        <progress max={100} value={percent} aria-label="Downloaded">
          {percent}%
        </progress>
      )}
      <p className={failed ? 'bad' : ''} role={failed ? 'alert' : undefined}>
        {words(g)}
      </p>
      {g.phase === 'downloading' && !started && <p>{advice(g)}</p>}
      <div className="row">
        {going && (
          <button onClick={download.pause}>
            <Pause />
            Pause download
          </button>
        )}
        {g.phase === 'paused' && (
          <button onClick={download.resume}>
            <Play />
            Go on
          </button>
        )}
        {g.phase === 'complete' && (
          <button onClick={() => void download.save()}>
            <DownloadSimple />
            Save a copy
          </button>
        )}
        {(going || g.phase === 'paused') && !started && (
          <button onClick={() => void download.remove()}>
            <Trash />
            Cancel and delete
          </button>
        )}
        {g.phase === 'complete' && !started && (
          <button onClick={() => void download.remove()}>
            <Trash />
            Delete from this device
          </button>
        )}
      </div>
    </section>
  )
}
