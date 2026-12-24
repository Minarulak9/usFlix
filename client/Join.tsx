import { useEffect, useState } from 'react'
import { ArrowClockwise } from '@phosphor-icons/react'
import { HOST_LINK, NAME_LIMIT, PROTOCOL, type JoinReply, type Me, type Seat } from '../shared/room'
import { About } from './About'
import { Brand } from './Brand'
import { Sheet } from './Screen'

const link = location.hash.slice(1),
  hostLink = link.startsWith(HOST_LINK)
const UNREACHABLE = 'Could not reach the room. Check your connection and try again.'
const problems: Record<string, string> = {
  link: hostLink
    ? 'This code was already used or is too old. Make a new one on the PC.'
    : 'This invitation no longer works. Ask the host for the newest link.',
  pin: 'That PIN is not right. Check it with the host.',
  locked: 'The host is not letting anyone in right now. Ask them, then try again.',
  full: 'This room is full. Someone has to leave before you can join.',
  name: 'Enter your name so the others know who joined.',
  removed: 'The host removed this device from the room.',
  update: 'UsFlix was updated. Reload this page and join again.',
}
export function Join({ enter }: { enter: (id: string, seat: Seat) => void }) {
  const [phase, go] = useState<'looking' | 'form' | 'joining' | 'waiting' | 'lost'>('looking'),
    [name, setName] = useState(localStorage.getItem('usflix-name') ?? ''),
    [pin, setPin] = useState(''),
    [error, fail] = useState(''),
    [wait, setWait] = useState(0),
    [about, openAbout] = useState(false)
  async function look() {
    const r = await fetch('/api/me', { signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw Error()
    return (await r.json()) as Me
  }
  function settle(me: { status: string; id: string; seat: Seat | null }) {
    if (me.status === 'in' && me.seat) {
      // The invitation has done its work and should not stay in the address bar.
      history.replaceState(null, '', '/')
      enter(me.id, me.seat)
    } else if (me.status === 'waiting') go('waiting')
    else return false
    return true
  }
  async function join() {
    go('joining')
    fail('')
    try {
      const r = await fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ protocol: PROTOCOL, invite: link, pin, name }),
        signal: AbortSignal.timeout(15000),
      })
      const reply: JoinReply = await r.json()
      if (!('error' in reply)) {
        if (!hostLink) localStorage.setItem('usflix-name', name.trim())
        settle(reply)
        return
      }
      if (reply.error === 'pin') setPin('')
      if (reply.error === 'slow') setWait(reply.wait ?? 30)
      fail(problems[reply.error] ?? '')
    } catch {
      fail(UNREACHABLE)
    }
    go('form')
  }
  useEffect(() => {
    // The dashboard opened this page itself, so there is nothing to ask.
    if (hostLink && location.hostname === '127.0.0.1') return void join()
    if (hostLink) return go('form')
    look()
      .then((me) => settle(me) || go(link ? 'form' : 'lost'))
      .catch(() => {
        fail(UNREACHABLE)
        go(link ? 'form' : 'lost')
      })
  }, [])
  useEffect(() => {
    if (phase !== 'waiting') return
    let stopped = false
    async function ask() {
      try {
        const me = await look()
        if (stopped) return
        if (me.status === 'refused' || me.status === 'none') {
          fail(me.status === 'refused' ? 'The host did not let this device in.' : problems.link)
          return go(link && me.status === 'none' ? 'form' : 'lost')
        }
        if (me.status === 'in') return void settle(me)
      } catch {
        /* Asks again in a moment. */
      }
      if (!stopped) timer = window.setTimeout(ask, 2000)
    }
    let timer = window.setTimeout(ask, 1000)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [phase])
  useEffect(() => {
    if (!wait) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])
  const busy = phase === 'joining'
  return (
    <main>
      <section className="card">
        <div className="art">
          <Brand />
        </div>
        <div className="content">
          <h1>{phase === 'waiting' ? 'Almost there' : 'Movie night'}</h1>
          {phase === 'looking' && <p className="sub">Opening the room…</p>}
          {phase === 'waiting' && (
            <p className="sub" role="status">
              The host has to let you in. Keep this page open.
            </p>
          )}
          {phase === 'lost' && (
            <>
              <p className="sub" role={error ? 'alert' : undefined}>
                {error ||
                  // The free ngrok address opens on its own page first, which can lose the part after #.
                  'Open the invitation again. The first visit can lose the last part of the link.'}
              </p>
              {error === UNREACHABLE && (
                <button className="main" onClick={() => location.reload()}>
                  <ArrowClockwise />
                  Try again
                </button>
              )}
            </>
          )}
          {(phase === 'form' || busy) && (
            <form
              className="join"
              onSubmit={(e) => {
                e.preventDefault()
                void join()
              }}
            >
              {hostLink ? (
                <p className="sub">
                  This connects your own phone as the host. Guests need the other link.
                </p>
              ) : (
                <>
                  <label>
                    Your name
                    <input
                      value={name}
                      maxLength={NAME_LIMIT}
                      autoComplete="nickname"
                      autoCapitalize="words"
                      required
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label>
                    Room PIN
                    <input
                      className="pin"
                      value={pin}
                      inputMode="numeric"
                      autoComplete="off"
                      pattern="[0-9]{4}"
                      title="Four digits from the host"
                      maxLength={4}
                      required
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    />
                  </label>
                </>
              )}
              {(error || wait > 0) && (
                <p role="alert">
                  {wait > 0 ? 'Too many tries. You can try again in ' + wait + ' seconds.' : error}
                </p>
              )}
              <button className="main" disabled={busy || wait > 0}>
                {busy ? 'Joining…' : hostLink ? 'Connect this phone' : 'Join room'}
              </button>
            </form>
          )}
          <button className="quietLink" onClick={() => openAbout(true)}>
            About UsFlix
          </button>
        </div>
      </section>
      {about && (
        <Sheet title="About UsFlix" closeLabel="Close" close={() => openAbout(false)}>
          <About />
        </Sheet>
      )}
    </main>
  )
}
