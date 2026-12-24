import { useEffect, useRef, useState, type RefObject } from 'react'

type Cue = { from: number; to: number; text: string }
const stamp = /(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/
const seconds = (text: string) => {
  const m = stamp.exec(text)
  return m ? +(m[1] ?? 0) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000 : NaN
}
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '', rlm: '' }

// SRT and WebVTT differ only in details that do not matter here. Everything stays plain text.
export function parse(source: string): Cue[] {
  const cues: Cue[] = []
  for (const block of source
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)) {
    const lines = block.split('\n'),
      at = lines.findIndex((l) => l.includes('-->'))
    if (at < 0) continue
    const [from, to] = lines[at].split('-->').map(seconds)
    const text = lines
      .slice(at + 1)
      .join('\n')
      .replace(/<[^>]*>|\{\\[^}]*\}/g, '')
      .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, name) => entities[name])
      .trim()
    if (text && from < to) cues.push({ from, to, text: text.slice(0, 500) })
    if (cues.length >= 20000) break
  }
  return cues
}
// Older subtitle files are often not UTF-8.
export function decode(bytes: ArrayBuffer) {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength))
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

// Subtitles belong to this device only.
export function useSubtitles(video: RefObject<HTMLVideoElement | null>) {
  const [line, show] = useState(''),
    [name, setName] = useState(''),
    [delay, setDelay] = useState(0),
    [on, turn] = useState(true),
    [problem, fail] = useState('')
  const cues = useRef<Cue[]>([]),
    track = useRef<TextTrack | null>(null)
  function fill(offset: number) {
    // Hidden, because the page draws the words itself, above the controls.
    const t = (track.current ??= video.current!.addTextTrack('subtitles'))
    t.mode = 'hidden'
    while (t.cues?.length) t.removeCue(t.cues[0])
    for (const c of cues.current)
      if (c.to + offset > 0) t.addCue(new VTTCue(Math.max(0, c.from + offset), c.to + offset, c.text))
    t.oncuechange = () => show(Array.from(t.activeCues ?? [], (c) => (c as VTTCue).text).join('\n'))
    show('')
  }
  async function open(file: File) {
    fail('')
    try {
      const found = file.size < 5e6 ? parse(decode(await file.arrayBuffer())) : []
      if (!found.length) throw Error()
      cues.current = found
      setName(file.name)
      setDelay(0)
      turn(true)
      fill(0)
    } catch {
      fail('No subtitles found in that file. Choose an SRT or VTT file.')
    }
  }
  const clear = () => {
    cues.current = []
    setName('')
    fail('')
    if (track.current) fill(0)
  }
  const shift = (by: number) => {
    const next = Math.round((delay + by) * 10) / 10
    setDelay(next)
    fill(next)
  }
  useEffect(() => () => void (track.current && (track.current.oncuechange = null)), [])
  return { line: on ? line : '', name, delay, on, problem, open, clear, shift, turn }
}
export type Subtitles = ReturnType<typeof useSubtitles>
