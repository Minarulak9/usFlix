import { useState, useRef, useEffect } from 'react'
import { Microphone, Stop, PaperPlaneTilt, Trash } from '@phosphor-icons/react'
import type { Role, Note } from '../shared/room'
import { Sheet } from './Screen'

// Normalize audio locally. Safari and Chrome can record different containers.
async function wav(blob: Blob) {
  const ac = new OfflineAudioContext(1, 1, 16000)
  const decoded = await ac.decodeAudioData(await blob.arrayBuffer())
  const samples = decoded.getChannelData(0).subarray(0, 16000 * 30)
  const bytes = samples.length * 2
  const data = new DataView(new ArrayBuffer(44 + bytes))
  function ascii(i: number, str: string) {
    for (const c of str) data.setUint8(i++, c.charCodeAt(0))
  }
  function u32(i: number, v: number) {
    data.setUint32(i, v, true)
  }
  function u16(i: number, v: number) {
    data.setUint16(i, v, true)
  }
  ascii(0, 'RIFF')
  u32(4, 36 + bytes)
  ascii(8, 'WAVEfmt ')
  u32(16, 16)
  u16(20, 1)
  u16(22, 1)
  u32(24, 16000)
  u32(28, 32000)
  u16(32, 2)
  u16(34, 16)
  ascii(36, 'data')
  u32(40, bytes)
  samples.forEach((v, i) => data.setInt16(44 + 2 * i, Math.max(-1, Math.min(1, v)) * 32767, true))
  return new Blob([data.buffer], { type: 'audio/wav' })
}
export function Voice({ role, notes, close }: { role: Role; notes: Note[]; close: () => void }) {
  const recorder = useRef<MediaRecorder | null>(null)
  const live = useRef(true)
  const [draft, setDraft] = useState<{ url: string; blob: Blob } | null>(null)
  const [busy, setBusy] = useState(''),
    [error, setError] = useState('')
  const [elapsed, seconds] = useState(0)
  useEffect(() => {
    return () => {
      live.current = false
      recorder.current?.stream.getTracks().forEach((t) => t.stop())
    }
  }, [])
  useEffect(
    () => () => {
      if (draft) URL.revokeObjectURL(draft.url)
    },
    [draft],
  )
  async function record() {
    setBusy('Allow microphone access…')
    setError('')
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true },
      })
      if (!live.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const r = (recorder.current = new MediaRecorder(stream))
      const parts: Blob[] = []
      r.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data)
      }
      r.onstop = async () => {
        clearTimeout(stop)
        clearInterval(tick)
        r.stream.getTracks().forEach((t) => t.stop())
        recorder.current = null
        if (!live.current) return
        setBusy('Preparing preview…')
        try {
          const blob = await wav(new Blob(parts, { type: r.mimeType }))
          if (live.current) setDraft({ blob, url: URL.createObjectURL(blob) })
        } catch {
          setError('Could not prepare that voice note. Record it again.')
        }
        setBusy('')
      }
      r.start()
      setBusy('Recording')
      seconds(0)
      const tick = setInterval(() => seconds((v) => v + 1), 1000)
      const stop = setTimeout(() => {
        if (r.state === 'recording') r.stop()
      }, 30000)
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      setError('Microphone unavailable. Allow it for this page in your browser settings.')
      setBusy('')
    }
  }
  async function send() {
    if (!draft) return
    setBusy('Sending…')
    setError('')
    try {
      const response = await fetch('/api/notes', { method: 'POST', body: draft.blob })
      if (!response.ok) throw Error()
      setDraft(null)
    } catch {
      setError('Could not send. Check your connection and try again.')
    }
    setBusy('')
  }
  return (
    <Sheet title="Voice notes" closeLabel="Close voice notes" close={close}>
      <p className="sub">Up to 30 seconds. The last 12 are kept.</p>
      <div className="clips">
        {notes
          .slice()
          .reverse()
          .map((n) => (
            <div key={n.id}>
              <small>
                {n.role === role ? 'You' : 'Partner'} ·{' '}
                {new Date(n.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </small>
              <audio controls preload="metadata" src={'/api/notes/' + n.id} />
            </div>
          ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {draft ? (
        <>
          <p>Listen before you send it</p>
          <audio controls src={draft.url} />
          <div className="row pairUp">
            <button
              className="second"
              aria-label="Delete recording"
              disabled={!!busy}
              onClick={() => setDraft(null)}
            >
              <Trash />
            </button>
            <button className="main" onClick={send} disabled={!!busy}>
              <PaperPlaneTilt />
              {busy || 'Send voice note'}
            </button>
          </div>
        </>
      ) : busy === 'Recording' ? (
        <button className="main" onClick={() => recorder.current?.stop()}>
          <Stop weight="fill" />
          Stop · {elapsed}s
        </button>
      ) : (
        <button className="main" disabled={!!busy} onClick={record}>
          <Microphone />
          {busy || 'Record a note'}
        </button>
      )}
    </Sheet>
  )
}
