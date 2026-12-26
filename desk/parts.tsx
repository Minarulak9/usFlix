import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Sheet } from '../client/Screen'
import { ask, useDesk } from './room'

// A second press while the first is still running does nothing. The button stays focusable, so
// keyboard users keep their place.
export function Button({
  run,
  look = 'second',
  disabled,
  label,
  submit,
  children,
}: {
  run?: () => unknown
  look?: 'main' | 'second' | 'plain' | 'danger'
  disabled?: boolean
  label?: string
  submit?: boolean
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  return (
    <button
      type={submit ? 'submit' : 'button'}
      className={look}
      disabled={disabled}
      aria-label={label}
      aria-busy={busy || undefined}
      onClick={async () => {
        if (busy || !run) return
        setBusy(true)
        try {
          await run()
        } finally {
          setBusy(false)
        }
      }}
    >
      {children}
    </button>
  )
}

// One group of the page: a picture, a name, and what belongs together.
export function Panel({
  id,
  icon,
  title,
  side,
  children,
}: {
  id: string
  icon: ReactNode
  title: string
  side?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="heading">
        {icon}
        <h2 id={id}>{title}</h2>
        {side}
      </div>
      {children}
    </section>
  )
}

// Copies text, and shows it for copying by hand when the browser refuses.
export function Copy({ text, look, children }: { text: string; look?: 'main'; children: string }) {
  const [state, setState] = useState<'' | 'done' | 'refused'>('')
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  // A new link or PIN makes the old result wrong.
  useEffect(() => setState(''), [text])
  return (
    <>
      <Button
        look={look}
        run={async () => {
          clearTimeout(timer.current)
          try {
            await navigator.clipboard.writeText(text)
            setState('done')
            timer.current = window.setTimeout(() => setState(''), 2500)
          } catch {
            setState('refused')
          }
        }}
      >
        {state === 'done' ? 'Copied' : children}
      </Button>
      <span className="sr-only" role="status">
        {state === 'done' ? 'Copied' : ''}
      </span>
      {state === 'refused' && (
        <label className="field full">
          Copy this text yourself
          <textarea readOnly rows={3} value={text} onFocus={(e) => e.target.select()} autoFocus />
        </label>
      )}
    </>
  )
}

export function Toggle({
  on,
  run,
  hint,
  children,
}: {
  on: boolean
  run: (on: boolean) => unknown
  hint: string
  children: string
}) {
  const [aim, setAim] = useState<boolean>()
  return (
    <label className="toggle">
      <span>
        {children}
        <small>{hint}</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={aim ?? on}
        onChange={async (e) => {
          setAim(e.target.checked)
          await run(e.target.checked)
          setAim(undefined)
        }}
      />
    </label>
  )
}

// The button on the page itself, for a dialog that was opened from another dialog.
let opener: Element | null = null
// A dialog that gives the focus back to the button that opened it.
export function Dialog({
  title,
  close,
  className,
  children,
}: {
  title: string
  close: () => void
  className?: string
  children: ReactNode
}) {
  const [before] = useState(() => {
    const from = document.activeElement
    if (!from?.closest('dialog')) opener = from
    return from
  })
  useEffect(
    () => () => {
      // After React has removed the dialog, otherwise the page behind it still refuses the focus.
      setTimeout(() => {
        const back = before?.isConnected ? before : opener
        if (back instanceof HTMLElement) back.focus()
      })
    },
    [],
  )
  return (
    <Sheet title={title} close={close} className={className} closeLabel="Close">
      {children}
    </Sheet>
  )
}

export function Confirm() {
  const { view, question } = useDesk()
  const now = view && question ? question(view) : null
  // What it asked about is already over.
  useEffect(() => {
    if (question && !now) ask()
  })
  if (!now) return null
  return (
    <Dialog title={now.title} close={() => ask()}>
      <p>{now.text}</p>
      <div className="actions end">
        <Button run={() => ask()}>Cancel</Button>
        <Button
          look="main"
          run={() => {
            ask()
            return now.run()
          }}
        >
          {now.yes}
        </Button>
      </div>
    </Dialog>
  )
}
