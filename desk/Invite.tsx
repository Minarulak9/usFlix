import { useEffect, useRef, useState } from 'react'
import {
  ArrowSquareOut,
  PaperPlaneTilt,
  SignOut,
  SlidersHorizontal,
  WarningCircle,
} from '@phosphor-icons/react'
import type { DeskView } from '../shared/desk'
import type { Settings } from '../shared/room'
import { Button, Copy, Panel, Toggle } from './parts'
import { act, ask, now, post } from './room'
import { ending, explain, invitation } from './words'

const refusedKey = (view: DeskView) => !view.running && /not accept your key/.test(view.status)

// Three steps, and only the next one stands out.
export function KeyForm({ done }: { done?: () => void }) {
  const [key, setKey] = useState(''),
    [problem, setProblem] = useState(''),
    [opened, setOpened] = useState(false),
    field = useRef<HTMLInputElement>(null)
  // Whoever comes back from the ngrok page has the key and only needs to paste it.
  useEffect(() => {
    if (!opened) return
    const back = () => field.current?.focus()
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [opened])
  const pasting = opened || !!key
  return (
    <form
      className="keySteps"
      onSubmit={async (e) => {
        e.preventDefault()
        // An empty key would mean "forget the key".
        if (!key.trim()) return setProblem('Paste your ngrok key first.')
        const { ok, error } = await post('/key', { key })
        setKey('')
        if (ok) return done?.()
        setProblem(
          error === 'invalid'
            ? 'That does not look like an ngrok key. Copy it again and paste it here.'
            : explain(error),
        )
      }}
    >
      <ol>
        <li className={pasting ? 'done' : 'now'}>
          <b>Sign in to ngrok</b>
          <p className="hint">A free account is enough. The page opens in your browser.</p>
          <a
            className={'button ' + (pasting ? 'second' : 'main')}
            href="https://dashboard.ngrok.com/get-started/your-authtoken"
            target="_blank"
            rel="noreferrer"
            onClick={() => setOpened(true)}
          >
            <ArrowSquareOut />
            {opened ? 'Open ngrok again' : 'Open ngrok'}
          </a>
        </li>
        <li className={pasting ? 'now' : ''}>
          <b>Copy your key</b>
          <p className="hint">
            Look for “Your Authtoken” and click the copy button next to it. If you see another page after
            signing in, click the button above once more.
          </p>
        </li>
        <li className={pasting ? 'now' : ''}>
          <label className="field">
            Your ngrok key
            <input
              ref={field}
              type="password"
              value={key}
              onChange={(e) => {
                setKey(e.target.value)
                setProblem('')
              }}
              placeholder="Paste it here"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="keyProblem keyHint"
              aria-invalid={!!problem}
            />
          </label>
          <p id="keyProblem" className="problem" role="alert">
            {problem}
          </p>
          <Button look={pasting ? 'main' : 'second'} submit>
            Save key
          </Button>
          <p id="keyHint" className="hint">
            The key stays on this PC. UsFlix never shows it again.
          </p>
        </li>
      </ol>
    </form>
  )
}

export function Invite({ view, first }: { view: DeskView; first: boolean }) {
  return (
    <Panel id="invite" icon={<PaperPlaneTilt />} title="Invite people">
      {view.remote ? (
        <Open view={view} first={first} />
      ) : view.running ? (
        <>
          <div className="bar" aria-hidden="true" />
          <p>Opening your room. Your link and PIN appear here once they work.</p>
          <p className="hint" role="status">
            {view.status}
          </p>
        </>
      ) : (
        <>
          <p className={/^Room ended/.test(view.status) ? 'hint' : 'problem'} role="status">
            {view.status}
          </p>
          {!view.key || refusedKey(view) ? (
            <>
              {!view.key && (
                <p>Your friends reach this PC through ngrok, a free service. You set it up only once.</p>
              )}
              <KeyForm />
            </>
          ) : (
            <>
              <p>Opening the room makes a link and a PIN for your friends.</p>
              <Button look={first ? 'main' : 'second'} run={() => act('/action/connect')}>
                Open the room
              </Button>
            </>
          )}
        </>
      )}
    </Panel>
  )
}

const allowance = {
  '': '',
  near: 'About three quarters of this month’s ngrok data is used. Photos, GIFs and voice messages use the most.',
  high: 'Almost all of this month’s ngrok data is used. Turn off photos, GIFs and voice messages under “Room options”, so the room stays open.',
  over: 'This month’s ngrok data is probably used up. ngrok can close the room at any moment.',
}
const newPin = () => act('/pin')
function Open({ view, first }: { view: DeskView; first: boolean }) {
  const { invite, pin, film } = view
  return (
    <>
      <p className="problem" role="status">
        {view.status}
      </p>
      <p className="problem" role="status">
        {allowance[view.traffic.level]}
      </p>
      {view.guarded && (
        <div className="notice" role="alert">
          <p>
            Somebody typed a wrong PIN too many times, so this PIN stopped working. Nobody new can join
            until you make a new one. People already inside can stay.
          </p>
          <Button look="main" run={newPin}>
            Make a new PIN
          </Button>
        </div>
      )}
      {view.locked && <p className="problem">The room is locked, so nobody new can join.</p>}
      {invite.expires < now() && (
        <p className="problem" role="status">
          <WarningCircle />
          This link has expired. Make a new one under “Room options”.
        </p>
      )}
      {!view.guarded && (
        <>
          <div className="pass">
            {invite.qr && (
              <img src={invite.qr} width={264} height={264} alt="QR code of the room link" />
            )}
            <div>
              <span id="pin">PIN</span>
              <output className="pin" aria-labelledby="pin">
                {pin}
              </output>
              <Copy text={pin}>Copy PIN</Copy>
            </div>
          </div>
          <div className="actions fill">
            <Copy
              look={first ? 'main' : undefined}
              text={invitation(invite.link, pin, film?.title ?? '', view.share.on)}
            >
              Copy invitation
            </Copy>
            <Copy text={invite.link}>Copy link only</Copy>
          </div>
          <p className="hint">
            Your friends see a page from ngrok first and tap “Visit Site” there. If the room then says
            that the link is not complete, they open your link once more.
          </p>
        </>
      )}
    </>
  )
}

export function Options({ view }: { view: DeskView }) {
  const mb = Math.ceil(view.extras.used / 1048576)
  return (
    <Panel id="options" icon={<SlidersHorizontal />} title="Room options">
      <div className="group">
        <h3>Joining</h3>
        <Toggle
          on={view.approval}
          run={(approval) => act('/settings', { approval })}
          hint="You let each person in yourself."
        >
          Ask me before anyone joins
        </Toggle>
        <Toggle
          on={view.locked}
          run={(locked) => act('/settings', { locked })}
          hint="Nobody new can join, even with the PIN."
        >
          Lock the room
        </Toggle>
        {view.remote && (
          <div className="actions fill">
            <Button
              run={() =>
                ask(() => ({
                  title: 'Make a new link and PIN?',
                  text: 'The old link and PIN stop working at once. People already inside stay. Send the new invitation to everybody who still wants to join.',
                  yes: 'Make a new link',
                  run: () => act('/invite'),
                }))
              }
            >
              New link
            </Button>
            {!view.guarded && (
              <Button
                run={() =>
                  ask(() => ({
                    title: 'Make a new PIN?',
                    text: 'The old PIN stops working at once. The link stays the same, and people already inside stay.',
                    yes: 'Make a new PIN',
                    run: newPin,
                  }))
                }
              >
                New PIN
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="group">
        <h3>During the movie</h3>
        <label className="choice">
          Who can pause and skip
          <select
            value={view.settings.control}
            onChange={(e) => void act('/settings', { control: e.target.value as Settings['control'] })}
          >
            <option value="everyone">Everyone</option>
            <option value="host">Only me</option>
          </select>
        </label>
        <Toggle
          on={view.settings.call}
          run={(call) => act('/settings', { call })}
          hint={
            view.call.length
              ? view.call.length + ' in the call now. Turning this off ends it.'
              : 'Voice and video. Nobody is connected by itself.'
          }
        >
          Allow calls
        </Toggle>
        <Toggle
          on={view.settings.extras}
          run={(extras) => act('/settings', { extras })}
          hint={
            view.extras.full
              ? 'Turned off at ' + mb + ' MB to save your ngrok data. You can turn it on again.'
              : 'They use your ngrok data, ' + mb + ' MB so far. Turns off by itself at 200 MB.'
          }
        >
          Allow photos, GIFs and voice messages
        </Toggle>
      </div>
      <div className="group">
        <Button
          look="danger"
          run={() =>
            ask(() => ({
              title: 'End the room?',
              text: ending,
              yes: 'End the room',
              run: () => act('/action/end'),
            }))
          }
        >
          <SignOut />
          End the room
        </Button>
      </div>
    </Panel>
  )
}

// People at the door. Shown above everything else, because they wait for an answer.
export function Door({ view }: { view: DeskView }) {
  const { waiting } = view
  useEffect(() => {
    document.title = waiting.length ? waiting[0].name + ' wants to join · UsFlix' : 'UsFlix'
  }, [waiting[0]?.name])
  return (
    <div role="status">
      {waiting.length > 0 && (
        <ul className="door">
          {waiting.map((p) => (
            <li key={p.id}>
              <span>
                <b>{p.name}</b> wants to join
              </span>
              <Button run={() => act('/people/' + p.id + '/admit')} label={'Let in ' + p.name}>
                Let in
              </Button>
              <Button
                look="plain"
                run={() => act('/people/' + p.id + '/refuse')}
                label={'No, do not let ' + p.name + ' in'}
              >
                No
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
