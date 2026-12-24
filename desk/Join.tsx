import { useState } from 'react'
import { Button, Dialog } from './parts'
import { findRoom } from './words'

export function Join({ close }: { close: () => void }) {
  const [text, setText] = useState(''),
    [problem, setProblem] = useState('')
  return (
    <Dialog title="Join another room" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const found = findRoom(text)
          if ('error' in found) return setProblem(found.error)
          window.open(found.link, '_blank', 'noopener,noreferrer')
          close()
        }}
      >
        <p>Did a friend invite you? Paste the invitation or its link. The room opens in a new tab.</p>
        <label className="field">
          Invitation
          <textarea
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby="joinProblem"
            aria-invalid={!!problem}
            autoFocus
          />
        </label>
        <p id="joinProblem" className="problem" role="alert">
          {problem}
        </p>
        <Button look="main" submit>
          Open the room
        </Button>
      </form>
    </Dialog>
  )
}
