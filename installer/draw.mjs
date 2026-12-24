// Draws the pictures of the setup program for every display scaling of Windows. Setup programs
// show only finished pictures. The words in them are also set as text, for screen readers.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { chromium } from '@playwright/test'

// Display scaling of 100, 125, 150, 175 and 200%.
export const scales = [96, 120, 144, 168, 192]
const PANEL = '#141218'
const slides = [
  [
    0,
    0,
    'Movie night,',
    'from anywhere.',
    'Watch the same scene at the same time, even when you’re miles apart.',
  ],
  [
    627,
    0,
    'An invitation',
    'just for friends.',
    'Share a private link and PIN. Lock the room once everyone is in.',
  ],
  [
    0,
    627,
    'Start watching',
    'as it downloads.',
    'On supported devices, play once enough of the movie has buffered.',
  ],
  [
    627,
    627,
    'Hear every laugh.',
    'Join when you like.',
    'Talk over a favorite scene or just watch. You decide when to join a call.',
  ],
]
const arrow = '<svg viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>'
const buttons = {
  continue: { width: 176, kind: 'primary', label: 'Continue' + arrow },
  install: { width: 176, kind: 'primary', label: 'Install UsFlix' + arrow },
  open: { width: 176, kind: 'primary', label: 'Open UsFlix' + arrow },
  cancel: { width: 104, kind: 'minor', label: 'Cancel' },
  close: { width: 104, kind: 'minor', label: 'Close' },
  back: { width: 88, kind: 'minor', label: 'Back' },
  decline: { width: 104, kind: 'minor', label: 'Decline' },
  details: { width: 104, kind: 'minor', label: 'Details' },
}
// The order Windows expects.
const states = ['normal', 'hot', 'pressed', 'disabled', 'focused', 'hot']
const icons = {
  lock: '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3M12 14.5v2"/>',
  folder:
    '<path d="M3.5 18V6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18Z"/>',
  camera: '<rect x="3" y="6.5" width="12.5" height="11" rx="2.5"/><path d="m15.500 10.500 5-3v9l-5-3"/>',
  people:
    '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 19.500c.4-4 3-6 6.500-6s6.100 2 6.500 6M15.500 4.800a3.500 3.500 0 0 1 0 6.400M17.500 14c2.200.8 3.600 2.600 4 5.500"/>',
}
// The marks in the list of steps
const marks = {
  wait: '<circle cx="12" cy="12" r="9" stroke="#6f6a76"/>',
  now: '<circle cx="12" cy="12" r="9" stroke="#3b3038"/><path d="M12 3a9 9 0 1 0 9 9" stroke="#ff91a9" stroke-width="2.6"/>',
  done: '<circle cx="12" cy="12" r="9" stroke="#95eac8"/><path d="m8 12.300 2.700 2.600L16 9.600" stroke="#95eac8"/>',
  stop: '<circle cx="12" cy="12" r="9" stroke="#ff91a9"/><path d="M12 7.500v5.500m0 3.200v.1" stroke="#ff91a9"/>',
}
const turn = { previous: 'm14.500 6-6 6 6 6', next: 'm9.500 6 6 6-6 6' }
const heart =
  '<svg viewBox="0 0 32 32" style="stroke:#ff668d;stroke-width:2.4"><path d="M16 28 4 16C-4 6 9 -1 16 7 23 -1 36 6 28 16Z"/><path d="M14 11 21 15 14 19Z" stroke-linejoin="round" stroke-width="1.8"/></svg>'

function style() {
  const files = join(
    dirname(createRequire(import.meta.url).resolve('@fontsource/gelasio/package.json')),
    'files',
  )
  // Has the same widths as Georgia, for building where Georgia is missing.
  const face = (look) =>
    `@font-face { font-family: Gelasio; font-style: ${look}; src: url(data:font/woff2;base64,` +
    readFileSync(join(files, `gelasio-latin-400-${look}.woff2`)).toString('base64') +
    ') }'
  return `${face('normal')}${face('italic')}
  * { box-sizing: border-box }
  body { margin: 0; background: ${PANEL}; width: max-content; font-family: "Segoe UI", Inter, sans-serif }
  svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round }
  .row { display: flex }
  b { height: 46px; display: flex; align-items: center; justify-content: center; gap: 12px;
      border-radius: 9px; font-weight: 600; font-size: 15px }
  b svg { width: 18px; height: 18px }
  .primary { color: #2b0c19; background: #ff91a9; box-shadow: inset 0 1px #ffffff36 }
  .primary.hot { background: #ffadc0 }
  .primary.pressed { background: #ef7c96; box-shadow: none }
  .primary.focused { box-shadow: inset 0 0 0 2px #ff91a9, inset 0 0 0 4px ${PANEL} }
  .primary.disabled { color: #8d8094; background: #2a2430; box-shadow: none }
  .minor { color: #ede7f1; background: #201e24; border: 1px solid #302e33 }
  .minor.hot { background: #2f2d32; border-color: #47444c }
  .minor.pressed { background: #1a181e }
  .minor.focused { border: 2px solid #ff91a9 }
  .minor.disabled { color: #77717d; background: #19171d; border-color: #26242a }
  .tile { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 9px;
          background: #29202a; color: #ff91a9 }
  .tile svg { width: 22px; height: 22px; stroke-width: 1.6 }
  .done { display: grid; place-items: center; width: 60px; height: 60px; border-radius: 50%;
          background: #213330; color: #95eac8 }
  .done svg { width: 32px; height: 32px }
  .mark { width: 22px; height: 22px }
  .mark svg { display: block; width: 100%; height: 100%; stroke: initial }
  .turn { display: grid; place-items: center; border-radius: 50%; color: #fff9fb;
          background: #17131fb8; border: 1px solid #ffffff52 }
  .turn svg { width: 18px; height: 18px }
  .turn.hot { background: #ffffff33 }
  .turn.pressed { background: #ff91a966 }
  .turn.focused { border: 2px solid #ff91a9 }
  .art { position: relative; width: 535px; height: 594px; overflow: hidden }
  .art canvas { position: absolute; inset: 0; width: 100%; height: 100% }
  .art::after { content: ''; position: absolute; inset: 0;
    background: linear-gradient(#0d091566, transparent 22%, transparent 42%, #0d0915b8 72%, #0d0915f2) }
  .brand { position: absolute; z-index: 1; left: 38px; top: 34px; display: flex; align-items: center; gap: 10px;
           color: #fff9fb; font-size: 23px; font-weight: 700; letter-spacing: -0.8px; text-shadow: 0 1px 8px #0009 }
  .brand svg { width: 34px; height: 34px }
  .words { position: absolute; z-index: 1; left: 38px; bottom: 34px; color: #f7eff8 }
  .words div { font: 42px/46px Georgia, Gelasio, serif; letter-spacing: -1.2px; color: #fffaf7 }
  .words div + div { color: #ffb1bf; font-style: italic }
  .words p { width: 360px; height: 46px; margin: 14px 0 18px; font-size: 14.5px; line-height: 23px }
  .dots { display: flex; gap: 8px }
  .dots i { width: 6px; height: 6px; border-radius: 6px; background: #ffffff70 }
  .dots .now { width: 26px; background: #ff91a9 }`
}
function bitmap(path, { width, height, data }, clear) {
  // From the bottom line to the top, every line filled up to four bytes. A picture with clear
  // parts has a fourth byte for each point, and its colors are already mixed with it.
  const size = clear ? 4 : 3,
    line = Math.ceil((width * size) / 4) * 4,
    out = Buffer.alloc(54 + line * height),
    from = Buffer.from(data, 'base64')
  out.write('BM')
  out.writeUInt32LE(out.length, 2)
  out.writeUInt32LE(54, 10)
  out.writeUInt32LE(40, 14)
  out.writeInt32LE(width, 18)
  out.writeInt32LE(height, 22)
  out.writeUInt16LE(1, 26)
  out.writeUInt16LE(size * 8, 28)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const a = (y * width + x) * 4,
        b = 54 + (height - 1 - y) * line + x * size,
        part = from[a + 3] / 255
      out[b] = from[a + 2] * part
      out[b + 1] = from[a + 1] * part
      out[b + 2] = from[a] * part
      if (clear) out[b + 3] = from[a + 3]
    }
  writeFileSync(path, out)
}

export async function draw(out) {
  const art = readFileSync('design/installer-preview/UsFlix-Installer-Artwork.png').toString('base64'),
    look = style()
  const browser = await chromium.launch({ channel: process.env.USFLIX_BROWSER ?? 'chrome' })
  try {
    const reader = await browser.newPage()
    async function save(page, part, path, clear = false) {
      const png = await page.locator(part).screenshot({ omitBackground: clear })
      const pixels = await reader.evaluate(async (png) => {
        const image = await createImageBitmap(
            await (await fetch('data:image/png;base64,' + png)).blob(),
          ),
          c = new OffscreenCanvas(image.width, image.height).getContext('2d')
        c.drawImage(image, 0, 0)
        const { data } = c.getImageData(0, 0, image.width, image.height)
        let text = ''
        for (let i = 0; i < data.length; i += 32768)
          text += String.fromCharCode(...data.subarray(i, i + 32768))
        return { width: image.width, height: image.height, data: btoa(text) }
      }, png.toString('base64'))
      bitmap(path, pixels, clear)
    }
    for (const scale of scales) {
      const page = await browser.newPage({
        deviceScaleFactor: scale / 96,
        viewport: { width: 1200, height: 700 },
      })
      const show = (html) => page.setContent(`<!doctype html><style>${look}</style>${html}`)
      // Whole pixels at every scale, or the six pictures of a button would drift apart.
      const whole = (n) => Math.floor((n * scale) / 96) / (scale / 96)
      for (const [name, { width, kind, label }] of Object.entries(buttons)) {
        const size = `width:${whole(width)}px;height:${whole(46)}px`
        await show(
          '<div class="row">' +
            states.map((s) => `<b class="${kind} ${s}" style="${size}">${label}</b>`).join('') +
            '</div>',
        )
        await save(page, '.row', join(out, name + scale + '.bmp'))
      }
      for (const [name, shape] of Object.entries(icons)) {
        const size = `width:${whole(44)}px;height:${whole(44)}px`
        await show(`<div class="tile" style="${size}"><svg viewBox="0 0 24 24">${shape}</svg></div>`)
        await save(page, '.tile', join(out, 'icon-' + name + scale + '.bmp'))
      }
      for (const [name, shape] of Object.entries(marks)) {
        const size = `width:${whole(22)}px;height:${whole(22)}px`
        await show(`<div class="mark" style="${size}"><svg viewBox="0 0 24 24">${shape}</svg></div>`)
        await save(page, '.mark', join(out, 'mark-' + name + scale + '.bmp'))
      }
      for (const [name, shape] of Object.entries(turn)) {
        const size = `width:${whole(34)}px;height:${whole(34)}px`,
          one = (s) =>
            `<div class="turn ${s}" style="${size}"><svg viewBox="0 0 24 24"><path d="${shape}"/></svg></div>`
        await show(
          '<style>body{background:none}</style><div class="row">' +
            states.slice(0, 5).map(one).join('') +
            '</div>',
        )
        await save(page, '.row', join(out, name + scale + '.bmp'), true)
      }
      await show(
        `<div class="done" style="width:${whole(60)}px;height:${whole(60)}px"><svg viewBox="0 0 24 24"><path d="m4 12 5.300 5.200L20 6.700"/></svg></div>`,
      )
      await save(page, '.done', join(out, 'icon-done' + scale + '.bmp'))
      for (const [i, [x, y, first, second, text]] of slides.entries()) {
        const dots = slides.map((_, n) => `<i class="${n === i ? 'now' : ''}"></i>`).join('')
        await show(
          `<div class="art" style="width:${whole(535)}px;height:${whole(594)}px"><canvas></canvas><div class="brand">${heart}UsFlix</div><div class="words"><div>${first}</div><div>${second}</div><p>${text}</p><div class="dots" style="font-size:0;line-height:0">${dots}</div></div></div>`,
        )
        await page.evaluate(
          async ([png, x, y]) => {
            const image = await createImageBitmap(
                await (await fetch('data:image/png;base64,' + png)).blob(),
              ),
              c = document.querySelector('canvas'),
              ratio = devicePixelRatio
            c.width = c.offsetWidth * ratio
            c.height = c.offsetHeight * ratio
            const p = c.getContext('2d'),
              // A small inward crop keeps the neighboring scenes out.
              high = 615,
              wide = (high * c.width) / c.height
            p.imageSmoothingQuality = 'high'
            p.drawImage(image, x + 6 + (615 - wide) / 2, y + 6, wide, high, 0, 0, c.width, c.height)
            await document.fonts.ready
          },
          [art, x, y],
        )
        await page
          .locator('.art')
          .screenshot({ type: 'jpeg', quality: 92, path: join(out, `art${i + 1}-${scale}.jpg`) })
      }
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
