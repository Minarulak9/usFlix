// Draws the setup buttons in every state. Windows shows them on real buttons, so the keyboard,
// screen readers and the disabled state keep working.
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const arrow = '<svg viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>',
  buttons = {
    install: { width: 176, kind: 'primary', label: 'Install UsFlix' + arrow },
    close: { width: 176, kind: 'primary', label: 'Close' },
    cancel: { width: 104, kind: 'minor', label: 'Cancel' },
  },
  // The order Windows expects.
  states = ['normal', 'hot', 'pressed', 'disabled', 'focused', 'hot']
// Display scaling of 100, 125, 150, 175 and 200%.
export const scales = [96, 120, 144, 168, 192]
const style = `
  body { margin: 0; background: #141218; display: flex; width: max-content }
  b { box-sizing: border-box; height: 46px; display: flex; align-items: center; justify-content: center; gap: 12px;
      border-radius: 9px; font: 600 15px "Segoe UI"; }
  svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round }
  .primary { color: #2b0c19; background: #ff91a9; box-shadow: inset 0 1px #ffffff36 }
  .primary.hot { background: #ffadc0 }
  .primary.pressed { background: #ef7c96; box-shadow: none }
  .primary.focused { box-shadow: inset 0 0 0 2px #ff91a9, inset 0 0 0 4px #141218 }
  .primary.disabled { color: #8d8094; background: #2a2430; box-shadow: none }
  .minor { color: #ede7f1; background: #201e24; border: 1px solid #302e33 }
  .minor.hot { background: #2f2d32; border-color: #47444c }
  .minor.pressed { background: #1a181e }
  .minor.focused { border: 2px solid #ff91a9 }
  .minor.disabled { color: #77717d; background: #19171d; border-color: #26242a }`

export async function drawButtons(out: string, ffmpeg: string) {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const scale of scales) {
      const page = await browser.newPage({ deviceScaleFactor: scale / 96 })
      for (const [name, { width, kind, label }] of Object.entries(buttons)) {
        // Whole pixels at every scale, or the six pictures would drift apart.
        const w = Math.floor((width * scale) / 96) / (scale / 96),
          h = Math.floor((46 * scale) / 96) / (scale / 96)
        const row = states.map((s) => `<b class="${kind} ${s}" style="width:${w}px;height:${h}px">${label}</b>`)
        await page.setContent(`<!doctype html><style>${style}</style>${row.join('')}`)
        const png = join(out, name + scale + '.png')
        await page.locator('body').screenshot({ path: png })
        execFileSync(ffmpeg, ['-v', 'error', '-y', '-i', png, '-pix_fmt', 'bgr24', join(out, name + scale + '.bmp')])
        rmSync(png)
      }
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
