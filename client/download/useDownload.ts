import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Film } from '../../shared/room'
import type { Player } from '../player'
import { Download, type Getting } from './download'
import { stored } from './saved'

const over = ['stopped', 'failed', 'unreachable', 'complete']
// Connects one download at a time with the player and the room.
export function useDownload(player: RefObject<Player | null>, film: Film | null) {
  const [getting, show] = useState<Getting>(),
    [kept, setKept] = useState(0),
    current = useRef<Download>(undefined)
  const p = () => player.current!,
    tell = (event: string, value: unknown) => p().connected && p().socket.emit(event, value)
  const active = !!getting && !over.includes(getting.phase)

  async function drop(forget = false) {
    const old = current.current
    current.current = undefined
    show(undefined)
    if (!old) return
    tell('fetching', false)
    await old.close(forget)
  }
  async function start() {
    if (!film) return
    await drop()
    const mine = () => current.current === download
    const download: Download = new Download(film, p().video, {
      changed(now) {
        if (!mine()) return
        show(now)
        if (!over.includes(now.phase)) return
        if (now.phase !== 'complete') tell('fetching', false)
        void stored(film).then((part) => mine() && setKept(part))
      },
      play: async (source) => !mine() || p().load(source),
      swap: (source) => p().swap(source),
      stop: () => mine() && p().unload(),
    })
    current.current = download
    // A file chosen before was not the right one, or nobody would need this download.
    if (p().source) p().unload()
    tell('fetching', true)
    void download.start()
  }
  // Another movie, or none.
  useEffect(() => {
    if (current.current) {
      const playing = p().source?.stream || current.current.now.phase === 'complete'
      void drop()
      if (playing) p().unload()
    }
    setKept(0)
    let stopped = false
    if (film) void stored(film).then((part) => stopped || setKept(part))
    return () => {
      stopped = true
    }
  }, [film?.sample, film?.bytes])
  useEffect(() => {
    if (!getting) return
    // The server forgets this when the connection drops.
    const again = () => active && !p().movie && tell('fetching', true)
    p().socket.on('connect', again)
    const timer = setInterval(() => {
      const d = current.current
      if (!d) return
      d.refresh()
      tell('got', d.now.phase === 'complete' ? 1 : Math.min(0.999, d.now.stored / d.now.size))
    }, 1500)
    return () => {
      clearInterval(timer)
      player.current?.socket.off('connect', again)
    }
  }, [active, !!getting, getting?.phase === 'complete'])
  useEffect(() => () => void current.current?.close(), [])
  return {
    ...{ getting, active, kept, start, drop },
    pause: () => current.current?.pause(),
    resume: () => current.current?.resume(),
    watchNow: () => current.current?.watchNow(),
    save: () => current.current?.save(film?.title || 'Movie'),
    // Also takes the unfinished or finished copy off this device.
    async remove() {
      const playing = !!p().movie
      await drop(true)
      setKept(0)
      if (playing) p().unload()
    },
  }
}
