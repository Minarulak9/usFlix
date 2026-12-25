import { useRef, useState } from 'react'
import { FolderOpen, Globe, Lifebuoy, UserCircle } from '@phosphor-icons/react'
import { About as Credits } from '../client/About'
import { FREE, type Brought, type DeskView } from '../shared/desk'
import { NAME_LIMIT } from '../shared/room'
import { KeyForm } from './Invite'
import { Button, Copy, Dialog } from './parts'
import { act, ask, post } from './room'
import { explain } from './words'

declare const __NOTICES__: { name: string; version: string; license: string }[]

const pages = [
  { id: 'you', name: 'You and chat', Icon: UserCircle },
  { id: 'ngrok', name: 'Connection', Icon: Globe },
  { id: 'older', name: 'Older UsFlix', Icon: FolderOpen },
  { id: 'help', name: 'Help', Icon: Lifebuoy },
] as const
type Page = (typeof pages)[number]['id']

export function Settings({
  view,
  close,
  about,
}: {
  view: DeskView
  close: () => void
  about: () => void
}) {
  const [page, open] = useState<Page>('you'),
    list = useRef<HTMLDivElement>(null)
  const shown = pages.filter((p) => p.id !== 'older' || view.app)
  return (
    <Dialog title="Settings" close={close} className="settings">
      <div className="pages">
        <div
          ref={list}
          role="tablist"
          aria-label="Settings"
          onKeyDown={(e) => {
            const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
            if (!step) return
            e.preventDefault()
            const at = shown.findIndex((p) => p.id === page),
              next = (at + step + shown.length) % shown.length
            open(shown[next].id)
            ;(list.current!.children[next] as HTMLElement).focus()
          }}
        >
          {shown.map(({ id, name, Icon }) => (
            <button
              key={id}
              role="tab"
              id={'tab-' + id}
              aria-selected={page === id}
              aria-controls="page"
              tabIndex={page === id ? 0 : -1}
              onClick={() => open(id)}
            >
              <Icon weight={page === id ? 'fill' : 'regular'} />
              {name}
            </button>
          ))}
        </div>
        <div className="page" id="page" role="tabpanel" aria-labelledby={'tab-' + page} key={page}>
          {page === 'you' && (
            <>
              <Name view={view} />
              <Gifs view={view} />
            </>
          )}
          {page === 'ngrok' && (
            <>
              <Key view={view} />
              <Data view={view} />
            </>
          )}
          {page === 'older' && <Bring view={view} />}
          {page === 'help' && (
            <>
              {!view.running && (
                <section>
                  <h3>Try it on this PC</h3>
                  <p>
                    See what a guest sees, without internet. Open this link in a private browser window
                    and type the PIN {view.pin}. It works only on this PC.
                  </p>
                  <div className="actions">
                    <Copy text={view.invite.link}>Copy test link</Copy>
                  </div>
                </section>
              )}
              <Report />
              <section>
                <h3>About UsFlix</h3>
                <p>Version {view.version}, the creator, and the software it uses.</p>
                <Button run={about}>About and credits</Button>
              </section>
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}

function Name({ view }: { view: DeskView }) {
  const [name, setName] = useState(view.hostName),
    [answer, setAnswer] = useState('')
  return (
    <section>
      <h3>How friends see you</h3>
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
    </section>
  )
}

function Key({ view }: { view: DeskView }) {
  const [changing, setChanging] = useState(false)
  return (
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
  )
}

function Gifs({ view }: { view: DeskView }) {
  const { gifs } = view
  return (
    <section>
      <h3>GIFs for the chat</h3>
      <p>
        {gifs.ready
          ? gifs.ready + (gifs.ready === 1 ? ' GIF is' : ' GIFs are') + ' ready to share.'
          : 'There are no GIFs yet.'}{' '}
        {view.app
          ? 'Put .gif files into the GIF folder.'
          : 'Put .gif files into the folder media/gifs inside the UsFlix folder.'}
      </p>
      {view.app && (
        <div className="actions">
          <Button run={() => act('/gifs/open')}>Open the GIF folder</Button>
        </div>
      )}
      {gifs.skipped.length > 0 && <p className="problem">Not usable: {gifs.skipped.join(', ')}.</p>}
    </section>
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

const some = (n: number, one: string, more: string) => (n ? [n + ' ' + (n === 1 ? one : more)] : [])
function Bring({ view }: { view: DeskView }) {
  const [path, setPath] = useState(''),
    [key, setKey] = useState(false),
    [answer, setAnswer] = useState<{ text: string; ok: boolean }>()
  return (
    <section>
      <h3>From an older UsFlix</h3>
      <p>
        Did you use UsFlix from a folder before? Bring your saved places, surprises and GIFs here. The
        old folder stays as it is.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setAnswer(undefined)
          const { ok, error, data } = await post('/bring', { path, key })
          if (!ok)
            return setAnswer({
              ok,
              text:
                error === 'missing'
                  ? 'There is no UsFlix data in that folder. Choose the folder that contains “Start UsFlix”.'
                  : error === 'same'
                    ? 'This UsFlix already uses that folder.'
                    : error === 'failed'
                      ? 'That did not work. Nothing was changed. Close the older UsFlix and try again.'
                      : explain(error),
            })
          const b = data as Brought,
            all = [
              ...some(b.places, 'saved place', 'saved places'),
              ...some(b.surprises, 'surprise', 'surprises'),
              ...some(b.gifs, 'GIF', 'GIFs'),
              ...(b.key ? ['your ngrok key'] : []),
            ]
          setAnswer({
            ok,
            text: all.length ? 'Brought over: ' + all.join(', ') + '.' : 'Nothing new was found.',
          })
        }}
      >
        <label className="field">
          Folder of the older UsFlix
          <input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="C:\UsFlix"
            spellCheck={false}
            autoComplete="off"
          />
        </label>
        {!view.key && (
          <label className="choice">
            Also bring my ngrok key
            <input type="checkbox" checked={key} onChange={(e) => setKey(e.target.checked)} />
          </label>
        )}
        <Button submit>Bring over</Button>
        <p className={answer && !answer.ok ? 'problem' : 'hint'} role="status">
          {answer?.text}
        </p>
      </form>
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
