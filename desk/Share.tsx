import { CloudArrowDown } from '@phosphor-icons/react'
import type { Copy, DeskFilm, DeskView } from '../shared/desk'
import { isHost } from '../shared/room'
import { Panel, Toggle } from './parts'
import { act, ask } from './room'
import { Website } from './Website'
import { names } from './words'

const limits = [0, 5, 10, 20, 50, 100]
const speed = (bytes: number) => ((bytes * 8) / 1e6).toFixed(1) + ' Mbit/s'
function words(c: Copy) {
  const percent = Math.floor(c.got * 100) + '%'
  if (c.state === 'done') return 'Has the whole movie'
  if (c.state === 'waiting') return 'Waiting for a free place'
  if (c.state === 'connecting') return 'Connecting'
  return percent + (c.speed ? ', ' + speed(c.speed) : '')
}
// Off until the host turns it on, and off again with every new movie.
export function Share({ view, film }: { view: DeskView; film: DeskFilm }) {
  const { share } = view,
    { copies } = share,
    needs = (film.bytes * 8) / film.duration / 1e6,
    going = copies.filter((c) => c.state === 'sending' || c.state === 'connecting').length,
    room = share.limit && Math.max(share.limit - share.reserved, share.limit / 4),
    busy = copies.some((c) => c.state !== 'done')
  const set = (body: object) => act('/share', body)
  const turn = (on: boolean) => {
    if (on || !busy) return set({ on })
    ask(() => ({
      title: 'Stop sending the movie?',
      text: 'Downloads that are not finished stop at once, and those people can no longer watch. Whoever has the whole movie keeps it.',
      yes: 'Stop sending',
      run: () => set({ on: false }),
    }))
  }
  // People who have nothing to play yet.
  const without = view.people.filter((p) => !isHost(p) && !p.remote && !p.file)
  return (
    <Panel
      id="share"
      icon={<CloudArrowDown />}
      title="How friends get the movie"
      side={
        (share.on || film.link) && (
          <span className="chip on">{share.on ? 'Downloads on' : 'Link added'}</span>
        )
      }
    >
      {share.available && (
        <div className="group">
          <h3>Send from this PC</h3>
          <div className={'feature' + (share.on ? ' on' : '')}>
            <Toggle
              on={share.on}
              run={turn}
              hint={
                share.on
                  ? 'They see a Download button in the room. It goes straight from this PC to their device.'
                  : 'Turn this on to send it straight from this PC to their device.'
              }
            >
              Let guests download this movie
            </Toggle>
          </div>
          <div role="status">
            {share.problem && <p className="problem">{share.problem}</p>}
            {!share.on && !film.link && !share.problem && without.length > 0 && (
              <p className="hint">
                {names(without.map((p) => p.name))} {without.length === 1 ? 'has' : 'have'} no movie yet.
              </p>
            )}
          </div>
        </div>
      )}
      {share.on && (
        <>
          <div className="group">
            <h3>Downloads{copies.length > 0 && ' · ' + copies.length}</h3>
            {copies.length > 0 ? (
              <ul className="copies">
                {copies.map((c) => (
                  <li key={c.id} className={c.state}>
                    <div>
                      <b>{c.name}</b>
                      <span className={c.state === 'done' ? 'good' : ''}>{words(c)}</span>
                    </div>
                    {c.state !== 'done' && (
                      <progress max={1} value={c.got} aria-label={c.name + ' has downloaded'} />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">Nobody is downloading yet.</p>
            )}
          </div>
          <div className="group">
            <h3>Speed</h3>
            <div className="pair">
              <label className="field">
                Most upload to use
                <select
                  value={share.limit}
                  onChange={(e) => void set({ limit: Number(e.target.value) })}
                >
                  {limits.map((n) => (
                    <option key={n} value={n}>
                      {n ? n + ' Mbit/s' : 'No limit'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Downloads at the same time
                <select
                  value={share.atOnce}
                  onChange={(e) => void set({ atOnce: Number(e.target.value) })}
                >
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>
            {share.reserved > 0 && busy && (
              <p className="hint">
                The movie is sent more slowly during the call, so voices stay clear.
              </p>
            )}
            {room > 0 && going > 0 && going * needs > room && (
              <p className="problem" role="status">
                This limit is too low for {going === 1 ? 'one person' : going + ' people'} to watch while
                downloading. Raise it, or send to fewer people at the same time.
              </p>
            )}
            <p className="hint">
              To watch without waiting, each person needs about {Math.max(1, Math.ceil(needs * 1.2))}{' '}
              Mbit/s of your upload.
            </p>
          </div>
        </>
      )}
      <div className="group">
        <h3>Send with another website</h3>
        <Website key={film.version} film={film} />
      </div>
      <p className="hint last">Only share movies that you may share.</p>
    </Panel>
  )
}
