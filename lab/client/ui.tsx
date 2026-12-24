import { useState, type ReactNode } from 'react'
import { CheckCircle, WarningCircle } from '@phosphor-icons/react'

export type Outcome = { status: 'passed' | 'failed'; facts: Record<string, unknown> }
export type StepProps = { outcome?: Outcome; finish: (o: Outcome) => void }

export const megabytes = (n: number) =>
  n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : Math.round(n / 1e6) + ' MB'

export function Step({
  number,
  title,
  open,
  toggle,
  outcome,
  children,
}: {
  number: number
  title: string
  open: boolean
  toggle: () => void
  outcome?: Outcome
  children: ReactNode
}) {
  return (
    <li className={'step' + (open ? ' open' : '')}>
      <h2>
        <button aria-expanded={open} aria-controls={'step' + number} onClick={toggle}>
          <span className={'mark ' + (outcome?.status ?? '')} aria-hidden="true">
            {outcome ? outcome.status === 'passed' ? <CheckCircle weight="fill" /> : <WarningCircle weight="fill" /> : number}
          </span>
          <b>{title}</b>
          <small>{outcome ? (outcome.status === 'passed' ? 'Works' : 'Problem') : ''}</small>
        </button>
      </h2>
      {/* Hidden instead of removed, so a test keeps running while another step is open. */}
      <div id={'step' + number} className="body" hidden={!open}>
        {children}
      </div>
    </li>
  )
}
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="facts">
      {items.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Verdict({
  question,
  yes,
  no,
  answer,
}: {
  question: string
  yes: string
  no: string
  answer: (ok: boolean) => void
}) {
  return (
    <div className="verdict">
      <p>{question}</p>
      <button className="main" onClick={() => answer(true)}>
        <CheckCircle weight="fill" />
        {yes}
      </button>
      <button className="second" onClick={() => answer(false)}>
        {no}
      </button>
    </div>
  )
}
// Runs one action at a time and shows its error next to the button.
export function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function run(action: () => Promise<void> | void) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(say(err))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run, setError }
}
export function say(err: unknown) {
  const e = err as Error
  if (e?.name === 'QuotaExceededError') return 'There is not enough free space on this device for the movie.'
  if (e?.name === 'NotAllowedError') return 'Permission was not given. You can allow it in the browser settings and try again.'
  if (e?.name === 'NotFoundError') return 'No microphone or camera was found on this device.'
  if (e?.name === 'NoModificationAllowedError') return 'The movie is open in another tab. Close that tab and try again.'
  return e?.message || 'Something went wrong. Try again.'
}
