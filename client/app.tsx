import { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Play } from '@phosphor-icons/react'
import type { Role } from '../shared/room'
import { Brand, Cinema } from './Cinema'
import './style.css'
import './cinema.css'
import './chat.css'
import './gifts.css'
const invite = location.hash.slice(1)
function App() {
  const [role, setRole] = useState<Role>(),
    [error, fail] = useState(''),
    [busy, setBusy] = useState(!invite)
  useEffect(() => {
    if (!invite)
      fetch('/api/me')
        .then((r) => r.json())
        .then((d) => setRole(d.role))
        .catch(() => fail('Could not reach the room.'))
        .finally(() => setBusy(false))
  }, [])
  async function join() {
    setBusy(true)
    try {
      const r = await fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invite }),
      })
      if (!r.ok) throw Error()
      history.replaceState(null, '', '/')
      setRole((await r.json()).role)
    } catch {
      fail('This link is used or expired. Ask for a fresh invitation.')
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
              (invite
                ? 'Choose your downloaded movie after joining. It stays on your phone.'
                : busy
                  ? 'Checking invitation…'
                  : 'Open the invitation from the host to join.')}
          </p>
          {invite && !error && (
            <button className="main" disabled={busy} onClick={join}>
              <Play weight="fill" />
              {busy ? 'Joining…' : 'Join room'}
            </button>
          )}
        </div>
      </section>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
