import { CheckCircle, DeviceMobile, Monitor } from '@phosphor-icons/react'
import { active, isHost, standing, type Author, type Person, type State } from '../shared/room'

const shades = ['#ffb3c4', '#91f4cf', '#ffd28a', '#a9c8ff', '#e2b6ff', '#ffb899', '#a7e8f2', '#d9e58c']
function shade(by: Author) {
  if (by.host) return shades[0]
  let sum = 0
  for (const c of by.id) sum = (sum * 31 + c.charCodeAt(0)) >>> 0
  return shades[1 + (sum % (shades.length - 1))]
}
export const author = (p: Person): Author => ({ id: p.id, name: p.name, host: isHost(p) })
export function Avatar({ by }: { by: Author }) {
  return (
    <span className="avatar" style={{ background: shade(by) }} aria-hidden="true">
      {[...by.name][0]?.toUpperCase()}
    </span>
  )
}
export const list = (names: string[]) =>
  names.length < 3
    ? names.join(' and ')
    : names.length === 3
      ? names[0] + ', ' + names[1] + ' and ' + names[2]
      : names[0] + ', ' + names[1] + ' and ' + (names.length - 2) + ' others'

export function PersonRow({ state, person, you }: { state: State; person: Person; you: boolean }) {
  const ok = active(state, person)
  const tag = you ? 'You' : person.name === 'Host' ? '' : 'Host'
  const Device = person.seat === 'pc' ? Monitor : DeviceMobile
  return (
    <li className="row person">
      <Avatar by={author(person)} />
      <b>
        {person.name}
        {(you || isHost(person)) && (
          <small>
            {tag}
            {isHost(person) && (
              <Device aria-label={person.seat === 'pc' ? 'on the PC' : 'on the phone'} />
            )}
          </small>
        )}
      </b>
      <span className={ok ? 'ok' : ''}>
        {ok && <CheckCircle weight="fill" />}
        {standing(state, person)}
      </span>
    </li>
  )
}
