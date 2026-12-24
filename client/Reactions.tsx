import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { emojis, type Emoji } from '../shared/room'

const MAX_EMOJI = 8,
  MAX_GIFS = 2,
  // One reaction is a small group that rises from the bottom to the top.
  GROUP = 6,
  // Holding a button sends more. Together with the life of a group, all of them stay on screen.
  HOLD_MS = 450,
  REPEAT_MS = 500,
  LIFE_MS = 3900
export type Float = { key: number; emoji?: Emoji; gif?: string }

const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
export const useReducedMotion = () =>
  useSyncExternalStore(
    (done) => {
      motion.addEventListener('change', done)
      return () => motion.removeEventListener('change', done)
    },
    () => motion.matches,
  )
// The PC sends GIFs over the same uplink that keeps both phones in sync.
// Load a page at a time, and favorites one after another.
export const GIF_PAGE = 6
export const gifUrl = (id: string) => '/api/gifs/' + id

// A canvas shows only the first frame. Used for the tray and for reduced motion.
export function GifImage({ id, label, still }: { id: string; label: string; still?: boolean }) {
  const frozen = useReducedMotion() || !!still
  return <GifFrame key={String(frozen)} id={id} label={label} frozen={frozen} />
}
function GifFrame({ id, label, frozen }: { id: string; label: string; frozen: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [missing, lose] = useState(false),
    [drawn, draw] = useState(false)
  if (missing) return <span className="gifMissing">GIF unavailable</span>
  return (
    <>
      {/* Once copied, the animated original goes away so it cannot keep decoding unseen. */}
      {!(frozen && drawn) && (
        <img
          src={gifUrl(id)}
          alt={frozen ? '' : label}
          className={frozen ? 'gifSource' : 'gif'}
          onError={() => lose(true)}
          onLoad={(e) => {
            const c = canvas.current,
              image = e.currentTarget
            if (!c) return
            c.width = image.naturalWidth
            c.height = image.naturalHeight
            c.getContext('2d')?.drawImage(image, 0, 0)
            draw(true)
          }}
        />
      )}
      {frozen && <canvas ref={canvas} className="gif" role="img" aria-label={label} />}
    </>
  )
}
// Timers remove finished items, because animation events never fire with reduced motion.
export function useFloats() {
  const [floats, set] = useState<Float[]>([])
  const timers = useRef(new Set<number>()),
    next = useRef(0)
  useEffect(() => () => timers.current.forEach((t) => clearTimeout(t)), [])
  const [api] = useState(() => ({
    add(item: { emoji?: Emoji; gif?: string }) {
      const key = ++next.current
      const limit = item.gif ? MAX_GIFS : MAX_EMOJI
      set((all) => {
        const same = all.filter((f) => !!f.gif === !!item.gif)
        const drop = same.length >= limit ? same[0].key : 0
        return [...all.filter((f) => f.key !== drop), { ...item, key }]
      })
      const timer = window.setTimeout(
        () => {
          timers.current.delete(timer)
          set((all) => all.filter((f) => f.key !== key))
        },
        item.gif ? 4200 : LIFE_MS,
      )
      timers.current.add(timer)
    },
    clear: () => set([]),
  }))
  return { floats, ...api }
}
// Every emoji gets its own size, speed and curve, the same on each screen.
function path(seed: number, i: number) {
  const part = (n: number) => ((seed * n) % 17) / 16
  return {
    left: (i - 2.5) * 2.6 + 'cqw',
    fontSize: 24 + part(5) * 20 + 'px',
    animationDuration: 2.5 + part(7) * 0.8 + 's',
    animationDelay: i * 0.11 + 's',
    '--sway': (part(11) - 0.5) * 9 + 'cqw',
  } as CSSProperties
}
export function Floats({ floats }: { floats: Float[] }) {
  return (
    <div className="floats" aria-hidden="true">
      {floats.map((f) =>
        f.gif ? (
          <div key={f.key} className="floatGif">
            <GifImage id={f.gif} label="" />
          </div>
        ) : (
          <span key={f.key} className="float" style={{ left: 8 + ((f.key * 37) % 80) + '%' }}>
            {Array.from({ length: GROUP }, (_, i) => (
              <b key={i} style={path(f.key * GROUP + i, i)}>
                {f.emoji}
              </b>
            ))}
          </span>
        ),
      )}
    </div>
  )
}
const names: Record<Emoji, string> = {
  '❤️': 'heart',
  '😂': 'laugh',
  '😮': 'wow',
  '🥰': 'love',
  '😘': 'kiss',
  '👏': 'applause',
  '😍': 'adore',
  '😭': 'tears',
  '🔥': 'fire',
  '🎉': 'party',
  '👍': 'thumbs up',
  '🍿': 'popcorn',
}
export function QuickEmoji({ react, disabled }: { react: (e: Emoji) => void; disabled?: boolean }) {
  const timer = useRef(0),
    streamed = useRef(false),
    send = useRef(react)
  send.current = react
  const stop = () => clearTimeout(timer.current)
  useEffect(() => stop, [])
  useEffect(() => {
    if (disabled) stop()
  }, [disabled])
  function hold(e: Emoji) {
    stop()
    streamed.current = false
    const next = () => {
      streamed.current = true
      send.current(e)
      timer.current = window.setTimeout(next, REPEAT_MS)
    }
    timer.current = window.setTimeout(next, HOLD_MS)
  }
  return (
    <div
      className="quick"
      role="group"
      aria-label="Quick reactions. Hold one to send many."
      onContextMenu={(e) => e.preventDefault()}
    >
      {emojis.map((e) => (
        <button
          key={e}
          aria-label={'Send ' + names[e]}
          disabled={disabled}
          onPointerDown={(p) => !p.button && hold(e)}
          onPointerUp={stop}
          onPointerLeave={stop}
          onPointerCancel={stop}
          onClick={(c) => {
            // Letting go after holding is not one more. Keyboards have no pointer before a click.
            if (!streamed.current || !c.detail) react(e)
            streamed.current = false
          }}
        >
          {e}
        </button>
      ))}
    </div>
  )
}
