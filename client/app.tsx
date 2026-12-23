import { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowClockwise, Play } from '@phosphor-icons/react'
import type { Role } from '../shared/room'
import { Brand, Cinema } from './Cinema'
import './style.css'
import './cinema.css'
import './chat.css'
import './gifts.css'
const link = location.hash.slice(1)
// Opening a new link in this tab changes only the part after #, which does not reload.
window.addEventListener('hashchange', () => location.reload())
function App() {
  const [role, setRole] = useState<Role>(),
    [retry, allowRetry] = useState(false),
    [error, fail] = useState(''),
    [busy, setBusy] = useState(!link)
  useEffect(() => {
    if (!link)
      fetch('/api/me')
        .then((r) => r.json())
        .then((d) => setRole(d.role))
        .catch(() => fail('Could not reach the room. Check your connection and try again.'))
        .finally(() => setBusy(false))
  }, [])
  async function join() {
    setBusy(true)
    fail('')
    allowRetry(false)
    let status = 0
    try {
      const r = await fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invite: link }),
      })
      status = r.status
      if (!r.ok) throw Error()
      history.replaceState(null, '', '/')
      setRole((await r.json()).role)
    } catch {
      const unreachable = !status || status >= 500
      allowRetry(unreachable)
      fail(
        unreachable
          ? 'Could not reach the room. Check your connection and try again.'
          : status === 409
            ? 'This browser is already in the room as the other person. Open this link on the other phone.'
            : 'This link is used or expired. Ask your partner for a new link, or make one under New link on the PC.',
      )
    } finally {
      setBusy(false)
    }
  }
  return role ? (
    <Cinema role={role} />
  ) : (
    <main>
      <section className="card">
        <div className="art">
          <Brand />
        </div>
        <div className="content">
          <small>PRIVATE CINEMA</small>
          <h1>
            Movie night
            <br />
            for two
          </h1>
          <p className="sub">
            {error ||
              (link
                ? 'Join first, then choose the movie file on this phone.'
                : busy
                  ? 'Checking your link…'
                  : // The free ngrok address opens on its own page first, which can lose the part after #.
                    'Tap the link from your partner’s message again. If you scanned a QR code, scan it again.')}
          </p>
          {link && (!error || retry) && (
            <button className="main" disabled={busy} onClick={join}>
              <Play weight="fill" />
              {busy ? 'Joining…' : 'Join room'}
            </button>
          )}
          {!link && error && (
            <button className="main" onClick={() => location.reload()}>
              <ArrowClockwise />
              Try again
            </button>
          )}
        </div>
      </section>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
