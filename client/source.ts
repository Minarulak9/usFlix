import type { Movie } from '../shared/room'
import { neat } from '../shared/title'

// One way to play a movie, wherever its bytes come from.
export type Source = {
  url: string
  // The file name, shown only on this device.
  label: string
  // Still arriving while it plays.
  stream?: boolean
  // Runs once the browser knows how long the movie is.
  identify(duration: number): Promise<Movie>
  release(): void
}
const PIECE = 32768

export async function inspect(file: File, duration: number): Promise<Movie> {
  if (!file.size || !Number.isFinite(duration) || duration <= 0 || duration > 86400)
    throw Error('Choose a playable MP4 file.')
  const samples = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const p = Math.floor(Math.max(file.size - PIECE, 0) * f)
    return file.slice(p, p + PIECE)
  })
  const digest = await crypto.subtle.digest('SHA-256', await new Blob(samples).arrayBuffer())
  return {
    duration,
    bytes: file.size,
    sample: Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join(''),
  }
}
export function localFile(file: File): Source {
  const url = URL.createObjectURL(file)
  return {
    url,
    label: neat(file.name.replace(/\.[^.]+$/, '')),
    identify: (duration) => inspect(file, duration),
    release: () => URL.revokeObjectURL(url),
  }
}
// The movie chosen on the dashboard, for the host's own view on the same PC.
export const pcMovie = ({ url, movie }: { url: string; movie: Movie }): Source => ({
  url,
  label: '',
  identify: async () => movie,
  release() {},
})

export function metadata(video: HTMLVideoElement, url: string, patience = 20000) {
  return new Promise<void>((done, fail) => {
    const listening = new AbortController()
    const finish = (then: () => void) => {
      clearTimeout(timer)
      listening.abort()
      then()
    }
    const timer = setTimeout(() => finish(() => fail(Error('slow'))), patience)
    const { signal } = listening
    video.addEventListener('loadedmetadata', () => finish(done), { signal })
    video.addEventListener('error', () => finish(() => fail(Error('unplayable'))), { signal })
    video.src = url
    video.load()
  })
}
