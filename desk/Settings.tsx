import { useState } from 'react'
import { About as Credits } from '../client/About'
import type { DeskView } from '../shared/desk'
import { NAME_LIMIT } from '../shared/room'
import { KeyForm } from './Invite'
import { Button, Copy, Dialog } from './parts'
import { act, ask, post } from './room'
import { explain } from './words'

declare const __NOTICES__: { name: string; version: string; license: string }[]

export function Settings({
  view,
  close,
  about,
}: {
  view: DeskView
  close: () => void
  about: () => void
}) {
  const [name, setName] = useState(view.hostName),
    [answer, setAnswer] = useState(''),
    [changing, setChanging] = useState(false)
  const { gifs, invite } = view
  return (
    <Dialog title="Settings" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const { ok, error } = await post('/name', { name })
          setAnswer(ok ? 'Saved.' : error === 'invalid' ? 'Write a name first.' : explain(error))
        }}
      >
        <div className="inline">
          <label className="field">
            Your name
            <input
              value={name}
              maxLength={NAME_LIMIT}
              autoComplete="off"
              onChange={(e) => {
                setName(e.target.value)
                setAnswer('')
              }}
            />
          </label>
          <Button submit>Save name</Button>
        </div>
        <p className="hint" role="status">
          {answer || 'Your friends see this name in the room and in the chat.'}
        </p>
      </form>
      <section>
        <h3>ngrok key</h3>
        {!view.key ? (
          <p>There is no key yet. You add it under “Invite people”.</p>
        ) : view.running ? (
          <p>Your key is saved on this PC. End the room first to change or forget it.</p>
        ) : changing ? (
          <KeyForm done={() => setChanging(false)} />
        ) : (
          <>
            <p>Your key is saved on this PC.</p>
            <div className="actions">
              <Button run={() => setChanging(true)}>Change key</Button>
              <Button
                look="plain"
                run={() =>
                  ask(() => ({
                    title: 'Forget the ngrok key?',
                    text: 'You cannot open a room until you paste a key again. You can always find it on the ngrok website.',
                    yes: 'Forget the key',
                    run: () => act('/key', { key: '' }),
                  }))
                }
              >
                Forget key
              </Button>
            </div>
          </>
        )}
      </section>
      <section>
        <h3>GIFs for the chat</h3>
        <p>
          {gifs.ready
            ? gifs.ready + (gifs.ready === 1 ? ' GIF is' : ' GIFs are') + ' ready to share.'
            : 'There are no GIFs yet.'}{' '}
          Put .gif files into the folder media/gifs inside the UsFlix folder.
        </p>
        {gifs.skipped.length > 0 && <p className="problem">Not usable: {gifs.skipped.join(', ')}.</p>}
      </section>
      {!view.running && (
        <section>
          <h3>Try it on this PC</h3>
          <p>
            See what a guest sees, without internet. Open this link in a private browser window and type
            the PIN {view.pin}. It works only on this PC.
          </p>
          <div className="actions">
            <Copy text={invite.link}>Copy test link</Copy>
          </div>
        </section>
      )}
      <section>
        <Button run={about}>About and credits</Button>
      </section>
    </Dialog>
  )
}

export function About({ version, close }: { version: string; close: () => void }) {
  return (
    <Dialog title="About UsFlix" close={close}>
      <Credits />
      <p>Version {version}</p>
      <section>
        <h3>Software from others</h3>
        <p>UsFlix uses these open-source parts. Each one keeps its own license.</p>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Version</th>
              <th>License</th>
            </tr>
          </thead>
          <tbody>
            {__NOTICES__.map((n) => (
              <tr key={n.name}>
                <td>{n.name}</td>
                <td>{n.version}</td>
                <td>{n.license}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Dialog>
  )
}
