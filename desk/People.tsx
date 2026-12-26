import { UsersThree } from '@phosphor-icons/react'
import type { DeskView } from '../shared/desk'
import { CAPACITY, isHost, standing, viewers } from '../shared/room'
import { Button, Panel } from './parts'
import { act, ask, stateOf } from './room'
import { called, names } from './words'

export function People({ view }: { view: DeskView }) {
  const s = stateOf(view),
    guests = viewers(s).filter((p) => !isHost(p)).length,
    // The host has one place, even with two devices.
    count = guests + (viewers(s).some(isHost) ? 1 : 0)
  return (
    <Panel
      id="people"
      icon={<UsersThree />}
      title="People"
      side={
        <span className="chip">
          {count} of {CAPACITY}
        </span>
      }
    >
      {view.people.length ? (
        <ul className="rows">
          {view.people.map((p) => {
            const status = standing(s, p)
            return (
              <li key={p.id}>
                <div className="who">
                  <b>
                    {isHost(p) ? (p.seat === 'pc' ? 'You, on this PC' : 'You, on your phone') : p.name}
                  </b>
                  <span
                    className={
                      /^(Ready|Watching)$/.test(status)
                        ? 'good'
                        : status === 'Different file'
                          ? 'bad'
                          : ''
                    }
                  >
                    {status}
                  </span>
                </div>
                {!isHost(p) && (
                  <Button
                    look="plain"
                    label={'Remove ' + p.name}
                    run={() =>
                      ask((v) =>
                        v.people.some((q) => q.id === p.id)
                          ? {
                              title: 'Remove ' + p.name + '?',
                              text:
                                p.name + ' leaves the room at once and cannot come back with this link.',
                              yes: 'Remove ' + p.name,
                              run: () => act('/people/' + p.id + '/remove'),
                            }
                          : null,
                      )
                    }
                  >
                    Remove
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="hint">Nobody is here yet. People appear here when they join.</p>
      )}
      {view.struggling.length > 0 && (
        <p className="problem" role="status">
          {names(view.people.filter((p) => view.struggling.includes(p.id)).map(called))}: this movie is
          too heavy for the device, so it stutters there. A 1080p MP4 with H.264 video plays smoothly.
        </p>
      )}
      {s.film && view.people.some((p) => standing(s, p) === 'Different file') && (
        <p className="hint">
          “Different file” means that this person’s copy is not the same as yours. Send them your file
          again.
        </p>
      )}
    </Panel>
  )
}
