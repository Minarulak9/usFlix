import { useEffect, useState } from 'react'
import { canTurnScreen, fillScreen } from './Screen'

// Cinema view: real full screen where the browser has it, otherwise the page fills itself.
export function useCinemaView(active: boolean, reveal: () => void) {
  const [full, expand] = useState(false),
    // Phones that cannot turn their screen get a turned page instead.
    [turned, turn] = useState(false)
  const wide = active && full
  useEffect(() => {
    if (!active) return expand(false)
    const media = matchMedia(
      // The minimum width keeps an open portrait keyboard from looking like a rotation.
      '(orientation: landscape) and (max-height: 620px) and (min-width: 500px) and (pointer: coarse)',
    )
    const upright = matchMedia('(orientation: portrait)')
    let sideways = false
    function orient() {
      if (media.matches) {
        sideways = true
        expand(true)
      } else if (upright.matches && sideways) {
        // Turning the phone back up leaves cinema view, like other video apps.
        sideways = false
        expand(false)
      }
    }
    orient()
    media.addEventListener('change', orient)
    upright.addEventListener('change', orient)
    return () => {
      media.removeEventListener('change', orient)
      upright.removeEventListener('change', orient)
    }
  }, [active])
  useEffect(() => {
    if (!wide) {
      turn(false)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      return
    }
    // Leaving full screen with the phone's own back gesture leaves cinema view too.
    let filled = !!document.fullscreenElement
    function change() {
      if (filled && !document.fullscreenElement) expand(false)
      filled = !!document.fullscreenElement
    }
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [wide])
  // Runs inside the tap, because browsers allow full screen only then.
  function cinema(on: boolean) {
    expand(on)
    reveal()
    if (!on) return
    if (!matchMedia('(pointer: coarse)').matches) return void fillScreen(false)
    if (!canTurnScreen()) return turn(true)
    void fillScreen(true).then((done) => turn(!done))
  }
  // Turning the phone opened cinema view without a tap, so full screen has to wait for one.
  function tapped() {
    if (wide && !turned && !document.fullscreenElement && canTurnScreen()) void fillScreen(false)
  }
  return { wide, turned: wide && turned, cinema, leave: () => expand(false), tapped }
}
