// Messages on the movie data channel. helper/internal/wire is the other half.
export const HEADER = 12
export type Piece =
  | { kind: 'data'; index: number; offset: number; bytes: Uint8Array }
  | { kind: 'end'; index: number; length: number; sum: Uint8Array }
export function read(message: ArrayBuffer): Piece | null {
  if (message.byteLength <= HEADER) return null
  const v = new DataView(message),
    kind = v.getUint8(0),
    index = v.getUint32(4),
    value = v.getUint32(8),
    bytes = new Uint8Array(message, HEADER)
  if (kind === 1) return { kind: 'data', index, offset: value, bytes }
  if (kind === 2 && bytes.length === 32) return { kind: 'end', index, length: value, sum: bytes }
  return null
}
export type Note =
  | { t: 'meta'; size: number; chunk: number }
  | { t: 'digest'; sha256: string }
  | { t: 'error'; code: string }
export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
