// What the browser keeps of a downloaded movie: the movie itself, and a map that names it and
// lists its stored parts. Only one movie is kept at a time.
export const CHUNK = 2 ** 20
export const MOVIE_NAME = 'movie',
  MAP_NAME = 'movie.map'
// Format, size and fingerprint of the movie. The last byte says that every part was checked.
export const HEAD = 48
// One stored chunk: its number and its SHA-256.
export const ROW = 36
const FORMAT = 1
export type Wanted = { bytes: number; sample: string }

export function headOf({ bytes, sample }: Wanted) {
  const head = new Uint8Array(HEAD),
    v = new DataView(head.buffer)
  v.setUint32(0, FORMAT)
  v.setFloat64(4, bytes)
  for (let i = 0; i < 32; i++) head[12 + i] = parseInt(sample.slice(i * 2, i * 2 + 2), 16)
  return head
}
export const same = (head: Uint8Array, movie: Wanted) =>
  headOf(movie).every((byte, i) => i === HEAD - 1 || head[i] === byte)

// The map goes first. A movie without a map is simply overwritten.
export async function erase() {
  const folder = await navigator.storage.getDirectory()
  for (const name of [MAP_NAME, MOVIE_NAME]) await folder.removeEntry(name).catch(() => {})
}

// How much of this movie an earlier page already stored, from 0 to 1. Changes nothing.
export async function stored(movie: Wanted) {
  try {
    const folder = await navigator.storage.getDirectory(),
      map = await (await folder.getFileHandle(MAP_NAME)).getFile()
    const head = new Uint8Array(await map.slice(0, HEAD).arrayBuffer())
    if (!same(head, movie)) return 0
    const rows = Math.floor((map.size - HEAD) / ROW)
    // Only a checked movie counts as whole.
    return head[HEAD - 1] ? 1 : Math.min(0.99, rows / Math.ceil(movie.bytes / CHUNK))
  } catch {
    return 0
  }
}
