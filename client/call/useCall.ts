import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Caller, State } from '../../shared/room'
import type { Player } from '../player'
import { shareMicrophone } from '../Voice'
import { Call, type Kind } from './Call'

const names: Record<Kind, string> = { audio: 'microphone', video: 'camera' }
function explain(err: any, kind: Kind) {
  const device = names[kind]
  if (err?.name === 'NotAllowedError')
    return 'This page may not use the ' + device + '. Allow it in the browser settings, then try again.'
  if (err?.name === 'NotFoundError') return 'This device has no ' + device + '.'
  return 'The ' + device + ' did not start. Another app may be using it.'
}
const endings = {
  lost: 'The call was disconnected. You can join again.',
  off: 'The host has turned calls off.',
  unreachable:
    'This device cannot reach the host’s PC directly, so it cannot join the call. Being on the same Wi-Fi usually helps.',
}
const saved = (key: string) => localStorage.getItem(key) !== '0'

export function useCall(player: RefObject<Player | null>, state: State | undefined, id: string) {
  const call = useRef<Call>(undefined),
    [phase, go] = useState<'out' | 'joining' | 'in'>('out'),
    [problem, say] = useState(''),
    [, redraw] = useState(0),
    [busy, setBusy] = useState<Kind[]>([]),
    [speaking, setSpeaking] = useState(''),
    [cameras, setCameras] = useState(true),
    [deaf, setDeaf] = useState(false),
    // Only on this screen. The others still see this person.
    [hidden, setHidden] = useState(false),
    [volumes, setVolumes] = useState<Record<string, number>>({}),
    [lowers, setLowers] = useState(() => saved('usflix-lower')),
    [declined, decline] = useState(false)
  const people: Caller[] = state?.call ?? [],
    others = people.filter((p) => p.id !== id),
    p = () => player.current!
  const tell = async (change: Partial<Caller>): Promise<string | null> =>
    p()
      .socket.timeout(5000)
      .emitWithAck('call', change)
      .catch(() => 'gone')

  // The microphone and the camera never wait for each other.
  const wait = (kind: Kind, on: boolean) =>
    setBusy((all) => [...all.filter((k) => k !== kind), ...(on ? [kind] : [])])
  function out(message = '') {
    call.current = undefined
    p().calling = false
    shareMicrophone()
    go('out')
    setBusy([])
    setSpeaking('')
    say(message)
  }
  function join() {
    if (call.current) return
    say('')
    decline(false)
    setDeaf(false)
    setHidden(false)
    setCameras(true)
    go('joining')
    const mine = (call.current = new Call({
      changed: () => {
        if (call.current !== mine) return
        if (mine.joined) {
          p().calling = true
          go('in')
        }
        redraw((n) => n + 1)
      },
      ended: (why) => call.current === mine && out(endings[why]),
      stopped: (kind) => {
        shareMicrophone(mine.local.audio)
        void tell(kind === 'audio' ? { mic: false } : { camera: false })
        say('The ' + names[kind] + ' was disconnected.')
      },
    }))
    void mine.join()
  }
  function leave() {
    call.current?.leave()
    if (p().connected) p().socket.emit('hangup')
    out()
  }
  async function turn(kind: Kind, on: boolean) {
    const mine = call.current
    if (!mine?.joined) return
    say('')
    const key = kind === 'audio' ? 'mic' : 'camera'
    if (!on) {
      mine.turnOff(kind)
      if (kind === 'audio') shareMicrophone()
      return void tell({ [key]: false })
    }
    // Turning off always works at once. Only a second question for a device has to wait.
    if (busy.includes(kind)) return
    wait(kind, true)
    try {
      // The place for a camera first. The question for the device follows only if there is one.
      if (kind === 'video' && (await tell({ camera: true })) === 'cameras')
        return say('Four cameras are on already. Somebody has to turn theirs off first.')
      if (!(await mine.turnOn(kind))) return
      if (kind === 'audio') {
        shareMicrophone(mine.local.audio)
        await tell({ mic: true })
      }
    } catch (err) {
      if (call.current !== mine) return
      if (kind === 'video') void tell({ camera: false })
      say(explain(err, kind))
    } finally {
      if (call.current === mine) wait(kind, false)
    }
  }
  async function flip() {
    const mine = call.current,
      before = mine?.side
    if (!mine?.local.video || busy.includes('video')) return
    wait('video', true)
    const other = before === 'user' ? 'environment' : 'user'
    try {
      // Many phones cannot open the second camera while the first is still on.
      mine.local.video.onended = null
      mine.local.video.stop()
      await mine.turnOn('video', other)
    } catch {
      await mine.turnOn('video', before).catch(() => {
        mine.turnOff('video')
        void tell({ camera: false })
      })
      say('This device has no second camera.')
    } finally {
      if (call.current === mine) wait('video', false)
    }
  }
  const joined = phase === 'in'
  // The server no longer counts this device in: the host ended calls, or it was away too long.
  const listed = people.some((x) => x.id === id),
    wasListed = useRef(false)
  useEffect(() => {
    if (!joined || !p().connected) return void (wasListed.current = false)
    if (listed) wasListed.current = true
    else if (wasListed.current) {
      call.current?.leave()
      out(endings.lost)
    }
  }, [joined, listed])
  useEffect(() => {
    if (!joined) return
    const timer = setInterval(async () => {
      const mine = call.current,
        who = await mine?.speaking().catch(() => [])
      if (mine && mine === call.current) setSpeaking(who!.join())
    }, 250)
    return () => clearInterval(timer)
  }, [joined])
  useEffect(() => {
    if (joined) call.current?.sound((who) => (deaf ? 0 : (volumes[who] ?? 1)))
  })
  useEffect(() => {
    if (joined) call.current?.showCameras(cameras)
  }, [joined, cameras])
  // A new call asks again.
  useEffect(() => {
    if (!others.length) decline(false)
  }, [others.length])
  useEffect(() => () => call.current?.leave(), [])

  // Sound that is still on its way does not count after somebody muted.
  const heard = speaking.split(',').filter((who) => people.some((x) => x.id === who && x.mic))
  return {
    // The connection can end a moment before the reason arrives.
    problem: problem === endings.lost && state?.settings.call === false ? endings.off : problem,
    ...{ phase, people, others, busy, join, leave, turn, flip, deaf, setDeaf, hidden, setHidden },
    ...{ cameras, setCameras, volumes, lowers },
    allowed: !!state?.settings.call,
    invited: phase === 'out' && others.length > 0 && !declined,
    decline: () => decline(true),
    dismiss: () => say(''),
    speaking: heard,
    // Somebody else talks, so the movie turns down on this device alone.
    lower: lowers && joined && !deaf && heard.length > 0,
    setLowers(on: boolean) {
      localStorage.setItem('usflix-lower', on ? '1' : '0')
      setLowers(on)
    },
    setVolume: (who: string, level: number) => setVolumes((all) => ({ ...all, [who]: level })),
    mic: !!call.current?.local.audio,
    camera: call.current?.local.video,
    side: call.current?.side,
    weak: !!call.current?.weak,
    picture: (who: string) => call.current?.picture(who),
    hush: (on: boolean) => call.current?.hush(on),
  }
}
export type CallState = ReturnType<typeof useCall>
