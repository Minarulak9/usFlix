import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Seat } from '../shared/room'
import { Cinema } from './Cinema'
import { Join } from './Join'
import '@fontsource/caveat/latin-500.css'
import './style.css'
import './cinema.css'
import './chat.css'
import './gifts.css'
import './room.css'
import './call/call.css'

// Opening a new link in this tab changes only the part after #, which does not reload.
window.addEventListener('hashchange', () => location.reload())
function App() {
  const [place, enter] = useState<{ id: string; seat: Seat }>()
  return place ? <Cinema {...place} /> : <Join enter={(id, seat) => enter({ id, seat })} />
}
createRoot(document.getElementById('root')!).render(<App />)
