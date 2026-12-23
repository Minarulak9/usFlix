import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { DownloadSimple, X } from '@phosphor-icons/react'
import { usePicture } from './picture'

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)',
  OPEN_MS = 560,
  CLOSE_MS = 420
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// A small picture that grows into the full view when tapped.
export function Photo({
  path,
  size,
  caption = '',
  opened,
  closed,
  className = 'photo',
  children,
}: {
  path: string
  size?: { w: number; h: number }
  caption?: string
  opened?: () => void
  closed?: () => void
  className?: string
  children?: ReactNode
}) {
  const { src, failed, retry } = usePicture(path)
  const small = useRef<HTMLImageElement>(null)
  const [open, show] = useState(false)
  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={failed ? 'Load photo again' : 'Open photo'}
        style={size && { aspectRatio: Math.max(0.7, Math.min(1.8, size.w / size.h)) }}
        onClick={() => {
          if (failed) return retry()
          if (!small.current?.naturalWidth) return
          show(true)
          opened?.()
        }}
      >
        {src ? (
          <img ref={small} src={src} alt={caption || 'Shared photo'} />
        ) : (
          <span className={failed ? '' : 'loading'}>{failed ? 'Tap to load' : ''}</span>
        )}
        {children}
      </button>
      {open && (
        <Viewer
          from={small}
          src={src}
          caption={caption}
          close={() => {
            show(false)
            closed?.()
          }}
        />
      )}
    </>
  )
}
// The picture itself travels from its place and back. The movie and chat behind it never
// change, they only dim.
function Viewer({
  from,
  src,
  caption,
  close,
}: {
  from: { current: HTMLImageElement | null }
  src: string
  caption: string
  close: () => void
}) {
  const box = useRef<HTMLDialogElement>(null),
    shade = useRef<HTMLDivElement>(null),
    big = useRef<HTMLImageElement>(null),
    leaving = useRef(false),
    finger = useRef<{ id: number; x: number; y: number } | null>(null),
    pulled = useRef(0)
  const [bars, showBars] = useState(false)
  const small = from.current!
  const [turned] = useState(
    () => !!small.closest('.turned') && matchMedia('(orientation: portrait)').matches,
  )
  // Where the big picture must start to cover the small one exactly.
  function start() {
    const r = small.getBoundingClientRect(),
      image = big.current!,
      w = image.offsetWidth,
      h = image.offsetHeight
    // Layout sizes ignore the tilt some small pictures have.
    const tw = small.offsetWidth,
      th = small.offsetHeight
    const middle = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    const x = turned ? middle.y : middle.x,
      y = turned ? innerWidth - middle.x : middle.y
    const scale = Math.max(tw / w, th / h),
      cutX = (1 - tw / (w * scale)) * 50,
      cutY = (1 - th / (h * scale)) * 50
    return {
      transform: `translate(${x - (image.offsetLeft + w / 2)}px, ${y - (image.offsetTop + h / 2)}px) scale(${scale})`,
      clipPath: `inset(${cutY}% ${cutX}% round ${10 / scale}px)`,
    }
  }
  const open = { transform: 'none', clipPath: 'inset(0% 0% round 0px)' }
  useLayoutEffect(() => {
    box.current!.showModal()
    small.style.visibility = 'hidden'
    if (still()) showBars(true)
    else {
      shade.current!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: OPEN_MS, easing: 'ease-out' })
      big.current!.animate([start(), open], { duration: OPEN_MS, easing: EASE })
      setTimeout(() => showBars(!leaving.current), OPEN_MS * 0.55)
    }
    return () => {
      small.style.visibility = ''
    }
  }, [])
  function leave() {
    if (leaving.current) return
    leaving.current = true
    showBars(false)
    // The chat may have closed or scrolled underneath. Without a place to return to, just fade.
    const home = small.isConnected && small.offsetWidth > 0
    if (still()) return close()
    const now = {
      transform: big.current!.style.transform || 'none',
      clipPath: 'inset(0% 0% round 0px)',
    }
    shade.current!.animate([{ opacity: shade.current!.style.opacity || 1 }, { opacity: 0 }], {
      duration: CLOSE_MS,
      easing: 'ease-in-out',
      fill: 'forwards',
    })
    const back = big.current!.animate(home ? [now, start()] : [{ opacity: 1 }, { opacity: 0 }], {
      duration: CLOSE_MS,
      easing: EASE,
      fill: 'forwards',
    })
    back.onfinish = close
  }
  // Pulling the picture up or down follows the finger, then lets go of it.
  function pull(e: PointerEvent) {
    const f = finger.current
    if (!f || f.id !== e.pointerId) return
    pulled.current = turned ? f.x - e.clientX : e.clientY - f.y
    big.current!.style.transform = `translateY(${pulled.current}px) scale(${1 - Math.min(0.25, Math.abs(pulled.current) / 1400)})`
    shade.current!.style.opacity = String(1 - Math.min(0.6, Math.abs(pulled.current) / 500))
  }
  function drop() {
    if (!finger.current) return
    finger.current = null
    const far = Math.abs(pulled.current)
    if (far > 90) return leave()
    const image = big.current!
    if (far > 0 && !still())
      image.animate([{ transform: image.style.transform }, { transform: 'none' }], {
        duration: 260,
        easing: EASE,
      })
    image.style.transform = ''
    shade.current!.style.opacity = ''
    if (far < 8) showBars(!bars)
    pulled.current = 0
  }
  const ratio = small.naturalWidth / small.naturalHeight
  return (
    <dialog
      ref={box}
      className={'viewer ' + (turned ? 'sideways ' : '') + (bars ? 'bars' : '')}
      aria-label="Photo"
      onCancel={(e) => {
        e.preventDefault()
        leave()
      }}
    >
      <div className="shade" ref={shade} onClick={leave} />
      <img
        ref={big}
        src={src}
        alt={caption || 'Shared photo'}
        draggable={false}
        style={{ aspectRatio: ratio, width: `min(100cqw, ${100 * ratio}cqh)` }}
        onPointerDown={(e) => {
          if (e.button || finger.current || leaving.current) return
          e.currentTarget.setPointerCapture(e.pointerId)
          finger.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
          pulled.current = 0
        }}
        onPointerMove={pull}
        onPointerUp={drop}
        onPointerCancel={drop}
      />
      <div className="viewerTop">
        <button type="button" aria-label="Close" onClick={leave}>
          <X weight="bold" />
        </button>
        <a href={src} download="UsFlix-photo.jpg" aria-label="Save photo">
          <DownloadSimple weight="bold" />
        </a>
      </div>
      {caption && <p className="viewerText">{caption}</p>}
    </dialog>
  )
}
