import type { Copy, DeskFilm, DeskView } from '../shared/desk'
import { Toggle } from './parts'
import { act, ask } from './room'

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
  return (
    <section aria-label="Send the movie">
      <Toggle
        on={share.on}
        run={turn}
        hint="It opens by itself once it is complete. It goes straight from this PC to their device."
      >
        Let guests download this movie
      </Toggle>
      <div role="status">{share.problem && <p className="problem">{share.problem}</p>}</div>
      {share.on && (
        <>
          <p className="hint">
            To watch without waiting, each person needs about {Math.max(1, Math.ceil(needs * 1.2))}{' '}
            Mbit/s of your upload. Only share movies that you may share.
          </p>
          <label className="choice">
            Most upload to use
            <select value={share.limit} onChange={(e) => void set({ limit: Number(e.target.value) })}>
              {limits.map((n) => (
                <option key={n} value={n}>
                  {n ? n + ' Mbit/s' : 'No limit'}
                </option>
              ))}
            </select>
          </label>
          <label className="choice">
            Downloads at the same time
            <select value={share.atOnce} onChange={(e) => void set({ atOnce: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          {share.reserved > 0 && busy && (
            <p className="hint">The movie is sent more slowly during the call, so voices stay clear.</p>
          )}
          {room > 0 && going > 0 && going * needs > room && (
            <p className="problem" role="status">
              This limit is too low for {going === 1 ? 'one person' : going + ' people'} to watch while
              downloading. Raise it, or send to fewer people at the same time.
            </p>
          )}
          {copies.length > 0 ? (
            <ul className="rows">
              {copies.map((c) => (
                <li key={c.id}>
                  <div className="who">
                    <b>{c.name}</b>
                    <span className={c.state === 'done' ? 'good' : ''}>{words(c)}</span>
                    {c.state !== 'done' && (
                      <progress max={1} value={c.got} aria-label={c.name + ' has downloaded'} />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">Nobody is downloading yet. Guests see a Download button in the room.</p>
          )}
        </>
      )}
    </section>
  )
}
