import { useCallback, useEffect, useRef, useState } from 'react'
import {
  isHost,
  same,
  viewers,
  type Author,
  type Emoji,
  type Gift,
  type Message,
  type Note,
  type Seat,
  type State,
  type Surprise,
} from '../shared/room'
import { Conversation, type Content, type Entry } from './conversation'
import { arrange } from './Gifts'
import { forgetPictures } from './picture'
import { Player, type Preview } from './player'
import { useFloats } from './Reactions'
import type { Source } from './source'
import { movie, quietVoice } from './Voice'

// Everything that arrives from the room, and everything this device sends to it.
export function useRoom(id: string, seat: Seat, chatting: boolean) {
  const video = useRef<HTMLVideoElement>(null),
    player = useRef<Player | null>(null),
    talk = useRef<Conversation | null>(null),
    me = useRef<Author>({ id, name: '', host: isHost({ seat }) })
  const [state, setState] = useState<State>(),
    [error, notify] = useState(''),
    [online, setOnline] = useState(false),
    [rtt, latency] = useState<number>(),
    [preview, setPreview] = useState<Preview>('off'),
    [held, setHeld] = useState(false),
    [file, setFile] = useState<{ source?: Source; loading: boolean }>({ loading: false })
  const [notes, setNotes] = useState<Note[]>([]),
    [entries, setEntries] = useState<Entry[]>([]),
    [plans, setPlans] = useState<Surprise[]>([]),
    [gifts, setGifts] = useState<Gift[]>([]),
    [reveals, setReveals] = useState<Gift[]>([]),
    [popped, pop] = useState<Note | null>(null),
    [toast, setToast] = useState<Message | null>(null),
    [quiet, setQuietState] = useState(() => localStorage.getItem('usflix-quiet') === '1')
  const { floats, add: float, clear: clearFloats } = useFloats()
  const reading = useRef(''),
    toastTimer = useRef(0)
  // Socket callbacks outlive a render, so they read the current view from here.
  const view = useRef({ chatting, quiet })
  view.current = { chatting, quiet }
  const mine = (by: Author) => same(by, me.current)
  useEffect(() => {
    // Messages that were here before this device joined do not pop up.
    let known: Set<string> | undefined
    const p = (player.current = new Player(video.current!, id, seat, {
      state(s) {
        const self = s.people.find((x) => x.id === id)
        if (self) me.current.name = self.name
        setState(s)
      },
      notify,
      online: setOnline,
      latency,
      preview: setPreview,
      held: setHeld,
      source: (source, loading) => setFile({ source, loading }),
      notes(list) {
        setNotes(list)
        const fresh = known && list.filter((n) => !mine(n.by) && !known!.has(n.id)).at(-1)
        known = new Set(list.map((n) => n.id))
        if (!list.length) pop(null)
        else if (fresh && !view.current.quiet && !view.current.chatting) pop(fresh)
      },
    }))
    const conversation = (talk.current = new Conversation(
      p.socket,
      me.current,
      setEntries,
      (m) => {
        if (view.current.quiet) return
        if (m.gif) float({ gif: m.gif })
        // A photo being looked at is not replaced. The new message waits in the chat.
        else if (
          !mine(m.by) &&
          !view.current.chatting &&
          !document.querySelector('dialog.viewer[open]')
        ) {
          setToast(m)
          clearTimeout(toastTimer.current)
          toastTimer.current = window.setTimeout(() => setToast(null), m.photo ? 9000 : 5000)
        }
      },
      (r) => {
        if (!view.current.quiet) float({ emoji: r.emoji })
      },
    ))
    const shown = new Set<string>()
    p.socket.on('surprises', setPlans)
    p.socket.on('gifts', setGifts)
    p.socket.on('gift', (gift: Gift, received?: (shown: boolean) => void) => {
      // Stay silent while the page is hidden. The server offers the gift again.
      if (document.hidden) return received?.(false)
      if (!shown.has(gift.id)) {
        shown.add(gift.id)
        const { quiet } = view.current,
          current = reading.current
        setReveals((all) => arrange(all, gift, current, quiet))
      }
      received?.(true)
    })
    p.socket.on('disconnect', (reason) => {
      if (reason !== 'io server disconnect') return
      forgetPictures()
      setPlans([])
      setGifts([])
      setReveals([])
    })
    return () => {
      conversation.close()
      quietVoice()
      forgetPictures()
      p.close()
      clearTimeout(toastTimer.current)
    }
  }, [])
  // Two people stop the movie for a voice message, and it goes on afterwards unless somebody
  // pressed something else. In a bigger group only this device turns its movie down.
  useEffect(() => {
    let expected = 0,
      retry = 0,
      silenced = false
    movie.hold = () => {
      clearTimeout(retry)
      const p = player.current!,
        { state } = p
      if (!state?.clock.playing) return
      if (viewers(state).filter((x) => x.online).length <= 2 && p.controls) {
        expected = state.clock.rev + 1
        void p.command('listen')
      } else if (!p.video.muted) silenced = p.video.muted = true
    }
    movie.release = () => {
      const p = player.current!
      if (silenced) silenced = p.video.muted = false
      let tries = 0
      const resume = () => {
        const clock = p.state?.clock
        if (!expected || !clock || clock.rev > expected) expected = 0
        else if (clock.rev === expected) {
          expected = 0
          if (!clock.playing) void p.command('play')
        } else if (++tries < 15) retry = window.setTimeout(resume, 200)
        else expected = 0
      }
      resume()
    }
    return () => {
      clearTimeout(retry)
      movie.hold = movie.release = () => {}
    }
  }, [])
  const setQuiet = useCallback((value: boolean) => {
    localStorage.setItem('usflix-quiet', value ? '1' : '0')
    setQuietState(value)
    if (value) {
      clearFloats()
      setToast(null)
      pop(null)
    }
  }, [])
  const react = useCallback((emoji: Emoji) => {
    if (talk.current?.react(emoji) && !view.current.quiet) float({ emoji })
  }, [])
  const send = useCallback((content: Content) => talk.current!.send(content), [])
  const retry = useCallback((id: string) => talk.current!.retry(id), [])
  const discard = useCallback((id: string) => talk.current!.discard(id), [])
  const keepToast = () => clearTimeout(toastTimer.current)
  return {
    ...{ video, player, me: me.current, state, error, notify, online, rtt, preview, held, file, mine },
    ...{
      notes,
      entries,
      plans,
      gifts,
      reveals,
      setReveals,
      reading,
      popped,
      pop,
      toast,
      setToast,
      keepToast,
    },
    ...{ quiet, setQuiet, floats, react, send, retry, discard },
  }
}
