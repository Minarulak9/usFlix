import { useEffect, useState } from 'react'
import { DeviceMobile, Monitor, MonitorPlay } from '@phosphor-icons/react'
import type { DeskView } from '../shared/desk'
import type { Person } from '../shared/room'
import { Button, Dialog, Panel } from './parts'
import { act, ask, now, post, say } from './room'
import { explain } from './words'

const disconnect = (p: Person, device: string) => () =>
  ask((v) =>
    v.people.some((q) => q.id === p.id)
      ? {
          title: 'Disconnect ' + device + '?',
          text: 'The movie stops on ' + device + '. You can connect it again at any time.',
          yes: 'Disconnect',
          run: () => act('/people/' + p.id + '/remove'),
        }
      : null,
  )

async function openHere(app: boolean) {
  // The Windows app shows only the dashboard. The movie plays in the browser of this PC.
  if (app) return act('/pc/open')
  // Browsers only allow a new tab directly inside the click, so it opens before the address is known.
  const tab = window.open('about:blank', '_blank')
  if (!tab) return say('Your browser blocked the new tab. Allow pop-ups for this page, then try again.')
  tab.opener = null
  const { ok, error, data } = await post('/pc')
  if (ok) tab.location.href = data.link
  else {
    tab.close()
    say(explain(error))
  }
}

export function Watch({ view }: { view: DeskView }) {
  const pc = view.people.find((p) => p.seat === 'pc'),
    phone = view.people.find((p) => p.seat === 'phone')
  // Shown only when asked for, so nobody takes it for the invitation next to it.
  const [pairing, pair] = useState(false)
  const code = pairing && view.remote && !phone ? view.phone : null
  return (
    <Panel id="watch" icon={<MonitorPlay />} title="Where will you watch?">
      <ul className="rows">
        <li>
          <Monitor />
          <div className="who">
            <b>On this PC</b>
            <span className={pc?.online ? 'good' : ''}>
              {pc
                ? pc.online
                  ? 'Connected'
                  : 'Its tab is closed or offline'
                : view.app
                  ? 'Opens the movie in your browser.'
                  : 'Opens the movie in a new tab.'}
            </span>
          </div>
          {!pc?.online && (
            <Button run={() => openHere(view.app)}>{pc ? 'Open it again' : 'Watch on this PC'}</Button>
          )}
          {pc && (
            <Button look="plain" run={disconnect(pc, 'this PC')} label="Disconnect this PC">
              Disconnect
            </Button>
          )}
        </li>
        <li>
          <DeviceMobile />
          <div className="who">
            <b>On your phone</b>
            <span className={phone?.online ? 'good' : ''}>
              {phone
                ? phone.online
                  ? 'Connected'
                  : 'Reconnecting'
                : view.remote
                  ? 'Your phone can also control the movie.'
                  : 'Open the room first. Your phone uses the same address as your friends.'}
            </span>
          </div>
          {phone ? (
            <Button look="plain" run={disconnect(phone, 'your phone')} label="Disconnect your phone">
              Disconnect
            </Button>
          ) : (
            <Button disabled={!view.remote} run={async () => pair(await act('/phone'))}>
              Connect my phone
            </Button>
          )}
        </li>
      </ul>
      {code && <Code code={code} close={() => pair(false)} />}
      <p className="hint">
        You can also watch somewhere else, or not at all. This page always starts, pauses and skips the
        movie.
      </p>
    </Panel>
  )
}

function Code({ code, close }: { code: NonNullable<DeskView['phone']>; close: () => void }) {
  const [, draw] = useState(0)
  useEffect(() => {
    const id = setInterval(() => draw((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [])
  const left = Math.max(0, Math.ceil((code.expires - now()) / 1000))
  return (
    <Dialog title="Connect my phone" close={close}>
      <p>Point your phone’s camera at this code and open the link.</p>
      <img
        className="code"
        src={code.qr}
        width={264}
        height={264}
        alt="QR code that connects your phone"
      />
      <p className="hint">
        Only for your own phone, not for your friends. It works once, for {Math.floor(left / 60)}:
        {String(left % 60).padStart(2, '0')} more.
      </p>
    </Dialog>
  )
}
