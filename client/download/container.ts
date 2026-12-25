// Movies that cannot be cut into pieces, such as MKV. The browser's own player opens them once
// all of the file is here.
export type Kind = { type: string; ending: string }
type Track = { kind: 'video' | 'audio'; mime: string }

const latin = (b: Uint8Array) => {
  let text = ''
  for (let i = 0; i < b.length; i += 8192) text += String.fromCharCode(...b.subarray(i, i + 8192))
  return text
}
// The content decides, because a wrong extension is common.
export function kindOf(head: Uint8Array): Kind {
  if (head[0] !== 0x1a || head[1] !== 0x45 || head[2] !== 0xdf || head[3] !== 0xa3)
    return { type: 'video/mp4', ending: '.mp4' }
  return latin(head.subarray(0, 64)).includes('webm')
    ? { type: 'video/webm', ending: '.webm' }
    : { type: 'video/x-matroska', ending: '.mkv' }
}

// How MKV names a format, and how a browser is asked about it.
const codecs: [RegExp, string][] = [
  [/^V_MPEG4\/ISO\/AVC/, 'avc1.640028'],
  [/^V_MPEGH\/ISO\/HEVC/, 'hvc1.1.6.L120.B0'],
  [/^V_VP8/, 'vp8'],
  [/^V_VP9/, 'vp09.00.10.08'],
  [/^V_AV1/, 'av01.0.08M.08'],
  [/^A_AAC/, 'mp4a.40.2'],
  [/^A_MPEG\/L3/, 'mp3'],
  [/^A_OPUS/, 'opus'],
  [/^A_VORBIS/, 'vorbis'],
  [/^A_FLAC/, 'flac'],
]
// What the start of the file says about picture and sound. Asking the browser about these saves
// people from downloading gigabytes that their device cannot play.
export function tracksOf(start: Uint8Array): Track[] {
  const { type } = kindOf(start)
  if (type === 'video/mp4') return [{ kind: 'video', mime: type }]
  // Each track names its format: the mark 0x86, the length, then the name.
  const names = [...latin(start).matchAll(/\x86[\x80-\xff]([VA]_[A-Z0-9_./]+)/g)].map((m) => m[1])
  const first = (letter: string) => names.find((n) => n.startsWith(letter))
  const track = (kind: Track['kind'], name?: string): Track[] =>
    name
      ? [{ kind, mime: `${type}; codecs="${codecs.find(([is]) => is.test(name))?.[1] ?? name}"` }]
      : []
  // The first of each kind, like the browser's own player.
  const found = [...track('video', first('V_')), ...track('audio', first('A_'))]
  return found.length ? found : [{ kind: 'video', mime: type }]
}
