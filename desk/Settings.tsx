import { useState } from 'react'
import { About as Credits } from '../client/About'
import { FREE, type DeskView } from '../shared/desk'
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
      <Data view={view} />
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
      <Report />
    </Dialog>
  )
}

const size = (bytes: number) =>
  bytes < 1e9 ? Math.round(bytes / 1e6) + ' MB' : (bytes / 1e9).toFixed(1) + ' GB'
function Data({ view }: { view: DeskView }) {
  const { bytes, requests, budget, part, room } = view.traffic
  return (
    <section>
      <h3>ngrok data this month</h3>
      <p>
        About {size(bytes)} {budget > 0 && 'of ' + budget + ' GB'} and {requests.toLocaleString('en')}{' '}
        {budget === 1 && 'of ' + FREE.requests.toLocaleString('en')} requests
        {room.bytes > 0 && ', ' + size(room.bytes) + ' in this room'}.
      </p>
      {budget > 0 && <progress max={1} value={Math.min(1, part)} aria-label="Used this month" />}
      <label className="choice">
        My ngrok plan allows each month
        <select
          value={budget}
          onChange={(e) => void act('/traffic', { budget: Number(e.target.value) })}
        >
          <option value={1}>1 GB (free plan)</option>
          {[5, 20, 100].map((n) => (
            <option key={n} value={n}>
              {n} GB
            </option>
          ))}
          <option value={0}>Do not warn me</option>
        </select>
      </label>
      <p className="hint">
        An estimate for this PC only. The ngrok website shows the exact number. Movies and calls do not
        use it.
      </p>
    </section>
  )
}

function Report() {
  const [text, setText] = useState(''),
    [failed, setFailed] = useState(false)
  return (
    <section>
      <h3>Something does not work?</h3>
      <p>
        A report shows how the connections and this PC are doing. It has no names, links, PINs, movie
        titles or messages, and UsFlix sends it nowhere.
      </p>
      <div className="actions">
        <Button
          run={async () => {
            const r = await fetch('/diagnostics').catch(() => null)
            setFailed(!r?.ok)
            if (r?.ok) setText(JSON.stringify(await r.json(), null, 2))
          }}
        >
          {text ? 'Make it again' : 'Show the report'}
        </Button>
        {text && <Copy text={text}>Copy report</Copy>}
      </div>
      <p className="problem" role="status">
        {failed && 'The report could not be made. Try again.'}
      </p>
      {text && (
        <label className="field full">
          Report
          <textarea readOnly rows={8} value={text} />
        </label>
      )}
    </section>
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
