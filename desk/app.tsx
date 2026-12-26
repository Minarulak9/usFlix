import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { GearSix, Power, SignIn } from '@phosphor-icons/react'
import type { DeskView } from '../shared/desk'
import { watching } from '../shared/room'
import { ending } from './words'
import { Brand } from '../client/Brand'
import { Door, Invite, Options } from './Invite'
import { Join } from './Join'
import { Chosen, EmptyMovie, useChoose } from './Movie'
import { Button, Confirm } from './parts'
import { People } from './People'
import { Playback } from './Playback'
import { ask, movieOf, quit, refresh, stateOf, useDesk } from './room'
import { About, Settings } from './Settings'
import { SetUp, Steps } from './Steps'
import { Watch } from './Watch'
import './style.css'

function Board({ view }: { view: DeskView }) {
  const chooser = useChoose(view),
    [sheet, open] = useState<'' | 'settings' | 'about' | 'join'>('')
  const chosen = !!view.film || !!movieOf(view),
    { started } = view.clock,
    [later, putOff] = useState(false)
  // Friends cannot join without the key, so a new PC starts with nothing else.
  const setUp = !view.key && !later && !chosen && !view.running && !view.people.length
  // Only the next step is highlighted: choose, open the room, invite, start.
  const inviting = chosen && !started && !watching(stateOf(view)).length && !view.guarded
  return (
    <>
      <header>
        <Brand />
        <Button look="plain" run={() => open('join')}>
          <SignIn />
          <span>Join another room</span>
        </Button>
        <Button look="plain" run={() => open('settings')}>
          <GearSix />
          <span>Settings</span>
        </Button>
        <Button
          look="plain"
          run={() =>
            ask(() => ({
              title: 'Quit UsFlix?',
              text: 'This ends the room. ' + ending,
              yes: 'Quit UsFlix',
              run: quit,
            }))
          }
        >
          <Power />
          <span>Quit</span>
        </Button>
      </header>
      <main>
        <Door view={view} />
        <p className="problem" role="status">
          {view.unsaved &&
            'UsFlix cannot save on this PC, perhaps because the disk is full. The movie goes on, but your place in it may be lost.'}
        </p>
        {!started && <Steps view={view} setUp={chosen ? undefined : () => putOff(false)} />}
        {setUp ? (
          <SetUp later={() => putOff(true)} />
        ) : (
          <div className="columns">
            <div className="movieSide" id="movie">
              {started && <Playback view={view} />}
              {chosen ? (
                <Chosen view={view} choose={chooser.choose} picking={chooser.picking} />
              ) : (
                <EmptyMovie view={view} choose={chooser.choose} picking={chooser.picking} />
              )}
              {(chosen || view.running || view.people.length > 0) && <Watch view={view} />}
            </div>
            <div className="peopleSide">
              <Invite view={view} first={inviting} />
              {(view.running || view.people.length > 0) && <People view={view} />}
              {(view.running || view.people.length > 0) && <Options view={view} />}
            </div>
          </div>
        )}
      </main>
      <footer>
        <p>
          {view.app
            ? 'You can close this window while you watch. UsFlix stays next to the clock.'
            : 'Keep this PC awake and UsFlix open while you watch.'}
        </p>
        <Button look="plain" run={() => open('about')}>
          About UsFlix
        </Button>
      </footer>
      {sheet === 'join' && <Join close={() => open('')} />}
      {sheet === 'settings' && (
        <Settings view={view} close={() => open('')} about={() => open('about')} />
      )}
      {sheet === 'about' && <About version={view.version} close={() => open('')} />}
      {chooser.path}
    </>
  )
}

const Message = ({ title, text }: { title: string; text: string }) => (
  <main className="message" role="status">
    <Brand />
    <h1>{title}</h1>
    <p>{text}</p>
  </main>
)
function App() {
  const { view, lost, closed, notice } = useDesk()
  if (closed) return <Message title="Good night" text="UsFlix is closed." />
  if (lost)
    return (
      <Message
        title="UsFlix is not running"
        text="Open UsFlix on this PC again. This page then comes back by itself."
      />
    )
  if (!view) return null
  return (
    <>
      <Board view={view} />
      <Confirm />
      <div className="toast" role="alert">
        {notice && <p>{notice}</p>}
      </div>
    </>
  )
}
void refresh()
createRoot(document.getElementById('root')!).render(<App />)
