import { useEffect, useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react'

const START_PX = 6,
  EDGE = 8

// Lets a finger or the mouse move the call over the movie. It always stays inside the picture.
export function useDrag(on: boolean, turned: boolean) {
  const box = useRef<HTMLDivElement>(null),
    // Where the person has put it. The box returns there when a smaller screen grows again.
    spot = useRef<{ x: number; y: number }>(undefined),
    stop = useRef(() => {}),
    moved = useRef(false)
  function place() {
    const el = box.current,
      area = el?.offsetParent as HTMLElement | null
    if (!el || !area || !spot.current) return
    const inside = (at: number, room: number) => Math.max(EDGE, Math.min(at, room - EDGE)) + 'px'
    el.style.right = 'auto'
    el.style.left = inside(spot.current.x, area.clientWidth - el.offsetWidth)
    el.style.top = inside(spot.current.y, area.clientHeight - el.offsetHeight)
  }
  useLayoutEffect(() => {
    const el = box.current
    if (!on || !el) return
    place()
    const watch = new ResizeObserver(place)
    watch.observe(el)
    if (el.offsetParent) watch.observe(el.offsetParent)
    return () => watch.disconnect()
  }, [on])
  useEffect(() => () => stop.current(), [on, turned])
  return {
    ref: box,
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (e.isPrimary) moved.current = false
      if (!on || e.button || !e.isPrimary) return
      stop.current()
      const { offsetLeft: x, offsetTop: y } = e.currentTarget,
        { clientX, clientY, pointerId } = e
      function move(e: globalThis.PointerEvent) {
        if (e.pointerId !== pointerId) return
        const dx = e.clientX - clientX,
          dy = e.clientY - clientY
        if (!moved.current && Math.hypot(dx, dy) < START_PX) return
        moved.current = true
        // In turned cinema view, right on the page is down on the screen.
        spot.current = turned ? { x: x + dy, y: y - dx } : { x: x + dx, y: y + dy }
        place()
      }
      const end = (e: globalThis.PointerEvent) => e.pointerId === pointerId && stop.current()
      // On the whole window, because a quick mouse leaves the box between two moves.
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
      stop.current = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
      }
    },
    // The end of a drag is not a tap on the button below the finger.
    onClickCapture(e: MouseEvent) {
      if (!moved.current) return
      moved.current = false
      e.stopPropagation()
      e.preventDefault()
    },
  }
}
