import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { emojis, type Emoji } from '../shared/room'

const MAX_EMOJI = 8,
  MAX_GIFS = 2
export type Float = { key: number; emoji?: Emoji; gif?: string; right: number }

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
        return [...all.filter((f) => f.key !== drop), { ...item, key, right: 3 + ((key * 5) % 13) }]
      })
      const timer = window.setTimeout(
        () => {
          timers.current.delete(timer)
          set((all) => all.filter((f) => f.key !== key))
        },
        item.gif ? 4200 : 2400,
      )
      timers.current.add(timer)
    },
    clear: () => set([]),
  }))
  return { floats, ...api }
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
          <span key={f.key} className="float" style={{ right: f.right + '%' }}>
            {f.emoji}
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
}
export function QuickEmoji({ react, disabled }: { react: (e: Emoji) => void; disabled?: boolean }) {
  return (
    <div className="quick" role="group" aria-label="Quick reactions">
      {emojis.map((e) => (
        <button key={e} aria-label={'Send ' + names[e]} disabled={disabled} onClick={() => react(e)}>
          {e}
        </button>
      ))}
    </div>
  )
}
