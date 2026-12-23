import { memo, useEffect, useRef, useState } from 'react'
import {
  CaretLeft,
  CaretRight,
  Clock,
  Eye,
  ImageSquare,
  LockSimple,
  PaperPlaneTilt,
  Plus,
  Trash,
} from '@phosphor-icons/react'
import { giftLimits, kinds, type Kind, type Plan, type Surprise } from '../shared/room'
import { giftNames, KindIcon, Reveal } from './Gifts'
import { useVisibleArea } from './Chat'

const stamp = (n: number) =>
  [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n) % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':')
const problems: Record<string, string> = {
  invalid: 'Something is missing. Check the message, photo and time.',
  past: 'The movie is already past that moment. Choose a later time.',
  range: 'That is after the movie ends. Choose an earlier time.',
  busy: 'This surprise is already on its way.',
  full: 'You have 30 surprises. Delete one to add another.',
  missing: 'This surprise no longer exists.',
}
const states: Record<Surprise['status'], string> = {
  draft: 'Saved',
  scheduled: '',
  skipped: 'Skipped, not sent',
  waiting: 'Waiting for your partner',
  received: 'Delivered',
}
async function call(method: string, path: string, body?: unknown) {
  try {
    const r = await fetch('/api/surprises' + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    })
    if (r.ok) return ''
    const { error } = await r.json().catch(() => ({ error: '' }))
    return problems[error] || 'Could not save. Check your connection and try again.'
  } catch {
    return 'Could not save. Check your connection and try again.'
  }
}
// Drawing the picture again makes it small and leaves its location data behind.
async function upload(file: File) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  for (const quality of [0.85, 0.6]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality))
    if (!blob || blob.size > 2 * 1024 * 1024) continue
    const r = await fetch('/api/photos', { method: 'POST', body: blob })
    if (r.ok) return (await r.json()).id as string
    break
  }
  throw Error()
}
type Edit = Omit<Plan, 'mode'> & { timed: boolean; status?: Surprise['status'] }

function Editor({
  start,
  position,
  duration,
  online,
  done,
}: {
  start: Edit
  position: () => number
  duration: number
  online: boolean
  done: () => void
}) {
  const [item, set] = useState(start),
    [busy, work] = useState(''),
    [error, fail] = useState(''),
    [preview, show] = useState(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const change = (part: Partial<Edit>) => {
    set((old) => ({ ...old, ...part }))
    fail('')
  }
  const at = item.at ?? 0
  const parts = [Math.floor(at / 3600), Math.floor(at / 60) % 60, Math.floor(at) % 60]
  function setPart(i: number, value: string) {
    const next = [...parts]
    next[i] = Math.min(i ? 59 : 23, Math.max(0, Math.floor(+value) || 0))
    change({ at: next[0] * 3600 + next[1] * 60 + next[2] })
  }
  async function save(mode: Plan['mode']) {
    work('Saving…')
    const { id, kind, text, photo } = item
    const plan: Plan = {
      id,
      kind,
      text,
      at: item.at || null,
      mode,
      ...(kind === 'photo' && photo ? { photo } : {}),
    }
    const problem = await call('POST', '', plan)
    if (!live.current) return
    work('')
    if (problem) fail(problem)
    else done()
  }
  async function act(method: string, path: string) {
    work('Saving…')
    const problem = await call(method, '/' + item.id + path)
    if (!live.current) return
    work('')
    if (problem) fail(problem)
    else done()
  }
  const complete = item.kind === 'hearts' || (item.kind === 'letter' ? !!item.text.trim() : !!item.photo)
  const locked = !online || !!busy
  if (preview)
    return (
      <div className="plannerBody">
        <div className="stage">
          <Reveal
            gift={{ id: 'preview', kind: item.kind, text: item.text, photo: item.photo, time: 0 }}
            close={() => show(false)}
          />
        </div>
        <p className="empty">This is what your partner will see. Nothing has been sent.</p>
        <button className="second" onClick={() => show(false)}>
          Back to editing
        </button>
      </div>
    )
  return (
    <form
      className="plannerBody"
      onSubmit={(e) => {
        e.preventDefault()
        void save(item.timed ? 'schedule' : 'now')
      }}
    >
      <div className="kinds" role="group" aria-label="Kind of surprise">
        {kinds.map((kind) => (
          <button
            type="button"
            key={kind}
            aria-pressed={item.kind === kind}
            onClick={() => change({ kind, text: item.text.slice(0, giftLimits[kind]) })}
          >
            <KindIcon kind={kind} />
            {giftNames[kind]}
          </button>
        ))}
      </div>
      {item.kind === 'photo' && (
        <>
          {item.photo && <img className="chosen" src={'/api/photos/' + item.photo} alt="Chosen photo" />}
          <label className="pickPhoto">
            <ImageSquare />
            {busy === 'Adding photo…' ? busy : item.photo ? 'Choose another photo' : 'Choose a photo'}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={locked}
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                work('Adding photo…')
                fail('')
                try {
                  const photo = await upload(file)
                  if (live.current) change({ photo })
                } catch {
                  if (live.current) fail('Could not add that photo. Try a JPEG or PNG picture.')
                }
                if (live.current) work('')
              }}
            />
          </label>
          <p className="empty">Choosing a photo can pause the movie for both of you.</p>
        </>
      )}
      <label>
        {item.kind === 'letter' ? 'Your letter' : 'Short message (optional)'}
        <textarea
          rows={item.kind === 'letter' ? 5 : 2}
          maxLength={giftLimits[item.kind]}
          value={item.text}
          onChange={(e) => change({ text: e.target.value })}
        />
      </label>
      <div className="kinds when" role="group" aria-label="When to send">
        <button type="button" aria-pressed={!item.timed} onClick={() => change({ timed: false })}>
          Right away
        </button>
        <button type="button" aria-pressed={item.timed} onClick={() => change({ timed: true })}>
          At a movie time
        </button>
      </div>
      {item.timed && (
        <>
          <div className="moment">
            {['Hours', 'Minutes', 'Seconds'].map((label, i) => (
              <label key={label}>
                {label}
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={i ? 59 : 23}
                  value={String(parts[i])}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setPart(i, e.target.value)}
                />
              </label>
            ))}
          </div>
          <div className="row shortcuts">
            <button type="button" onClick={() => change({ at: Math.floor(position()) + 300 })}>
              In 5 minutes
            </button>
            {duration > 1 && (
              <button type="button" onClick={() => change({ at: Math.floor(duration) })}>
                At the end
              </button>
            )}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="main" disabled={locked || !complete || (item.timed && !item.at)}>
        {item.timed ? <Clock /> : <PaperPlaneTilt weight="fill" />}
        {item.timed ? 'Schedule surprise' : 'Send now'}
      </button>
      <div className="row plannerActions">
        <button type="button" className="second" disabled={!complete} onClick={() => show(true)}>
          <Eye />
          Preview
        </button>
        <button type="button" className="second" disabled={locked} onClick={() => save('draft')}>
          {item.status === 'scheduled' ? 'Unschedule' : 'Save for later'}
        </button>
        {item.status && (
          <button type="button" className="second" disabled={locked} onClick={() => act('DELETE', '')}>
            <Trash />
            Delete
          </button>
        )}
      </div>
    </form>
  )
}
export const Planner = memo(function Planner({
  items,
  online,
  duration,
  position,
  close,
}: {
  items: Surprise[]
  online: boolean
  duration: number
  position: () => number
  close: () => void
}) {
  const [edit, open] = useState<Edit | null>(null),
    [error, fail] = useState('')
  useVisibleArea()
  const create = (kind: Kind, timed: boolean) =>
    open({ id: crypto.randomUUID(), kind, text: '', at: null, timed })
  const row = (s: Surprise) => (
    <button
      key={s.id}
      className="planRow"
      disabled={s.status === 'waiting' && !online}
      onClick={async () => {
        fail('')
        if (s.status === 'waiting') {
          fail(await call('POST', '/' + s.id + '/cancel'))
          return
        }
        open({ ...s, timed: s.status === 'scheduled' || (s.status === 'draft' && s.at !== null) })
      }}
    >
      <span className="seal">
        <KindIcon kind={s.kind} />
      </span>
      {s.at !== null && <b>{stamp(s.at)}</b>}
      <span className="words">{s.text || giftNames[s.kind]}</span>
      {states[s.status] && <em>{states[s.status]}</em>}
      {s.status === 'waiting' ? <em>Cancel</em> : <CaretRight />}
    </button>
  )
  const scheduled = items.filter((s) => s.status === 'scheduled').sort((a, b) => a.at! - b.at!)
  const rest = items.filter((s) => s.status !== 'scheduled')
  return (
    <section className="chat planner" aria-label="Surprises">
      <div className="chatTop">
        <button
          aria-label={edit ? 'Back to surprises' : 'Close surprises'}
          onClick={() => (edit ? open(null) : close())}
        >
          <CaretLeft />
        </button>
        <h2>{edit ? giftNames[edit.kind] : 'Surprises'}</h2>
        <span className="private" title="Only you can see this">
          <LockSimple />
        </span>
      </div>
      {edit ? (
        <Editor
          key={edit.id}
          start={edit}
          position={position}
          duration={duration}
          online={online}
          done={() => open(null)}
        />
      ) : (
        <div className="plannerBody">
          <p className="only">Only you can see this</p>
          {error && <p role="alert">{error}</p>}
          <h3>Send now</h3>
          <div className="kinds tiles">
            {kinds.map((kind) => (
              <button key={kind} onClick={() => create(kind, false)}>
                <span className="seal">
                  <KindIcon kind={kind} />
                </span>
                {giftNames[kind]}
              </button>
            ))}
          </div>
          <h3>Scheduled</h3>
          {scheduled.length ? scheduled.map(row) : <p className="empty">Nothing scheduled yet.</p>}
          <button className="main" onClick={() => create('hearts', true)}>
            <Plus weight="bold" />
            Schedule surprise
          </button>
          {!!rest.length && <h3>Saved and sent</h3>}
          {rest.map(row)}
        </div>
      )}
    </section>
  )
})
