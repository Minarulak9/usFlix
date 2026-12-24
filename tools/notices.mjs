// Collects the license texts of everything by others that is inside the Windows app. They are read
// from the parts themselves, so the file always fits the versions that are really used.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { goSays } from './go.mjs'

const read = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n').trim()
const stored = (name) => read(join('tools/licenses', name + '.txt'))
const texts = (folder) =>
  readdirSync(folder, { withFileTypes: true })
    .filter((f) => f.isFile() && /^(licen[cs]e|unlicense|copying|copyright|notice)/i.test(f.name))
    .map((f) => read(join(folder, f.name)))

// The packages of the server and of the pages.
function packages() {
  const { packages } = JSON.parse(read('package-lock.json'))
  const used = Object.keys(packages).filter(
    (path) =>
      path && !packages[path].dev && (!packages[path].optional || path.endsWith('ngrok-win32-x64-msvc')),
  )
  return [...used, 'node_modules/tailwindcss'].map((path) => {
    const { version, license } = packages[path],
      name = path.split('node_modules/').at(-1),
      // The Windows part of ngrok is installed only on Windows, and has the license of the main part.
      folder = name.startsWith('@ngrok/') ? 'node_modules/@ngrok/ngrok' : path
    return { name, version, license, texts: texts(folder) }
  })
}
// The window, written in Rust.
function crates(target) {
  const { packages } = JSON.parse(
    execFileSync(
      'cargo',
      ['metadata', '--format-version', '1', '--locked', '--filter-platform', target],
      { cwd: 'app', encoding: 'utf8', maxBuffer: 1e9 },
    ),
  )
  const folder = (name) => dirname(packages.find((p) => p.name === name).manifest_path)
  // A few come without their text. It is the same as in another part of the same project or license.
  const same = {
    'alloc-stdlib': () => texts(folder('alloc-no-stdlib')),
    'clipboard-win': () => texts(folder('error-code')),
    selectors: () => texts(folder('cssparser')),
    'tauri-plugin': () => texts(folder('tauri')),
    'webview2-com': () => [stored('webview2-rs')],
    'webview2-com-macros': () => [stored('webview2-rs')],
    'webview2-com-sys': () => [stored('webview2-rs')],
  }
  return packages
    .filter((p) => p.source)
    .map((p) => {
      const own = texts(dirname(p.manifest_path))
      return { ...p, name: p.name + ' (Rust)', texts: own.length ? own : (same[p.name]?.() ?? []) }
    })
}
// Exactly the modules that Go has put into the helper.
function modules(helper) {
  const store = goSays('env', 'GOMODCACHE'),
    escaped = (path) => path.replace(/[A-Z]/g, (c) => '!' + c.toLowerCase())
  const found = [...goSays('version', '-m', helper).matchAll(/^\tdep\t(\S+)\t(\S+)/gm)].map(
    ([, name, version]) => ({ name, version, texts: texts(join(store, escaped(name) + '@' + version)) }),
  )
  const go = goSays('env', 'GOROOT')
  // Some systems keep the license of Go somewhere else.
  const text = existsSync(join(go, 'LICENSE')) ? read(join(go, 'LICENSE')) : ''
  return [
    { name: 'Go', version: goSays('env', 'GOVERSION').slice(2), texts: text ? [text] : [] },
    ...found,
  ]
}

export function notices({ nodeText, nodeVersion, helper, gnu, target }) {
  const parts = [
    { name: 'Node.js, with the parts inside it', version: nodeVersion, texts: [read(nodeText)] },
    ...packages(),
    ...modules(helper),
    ...crates(target),
    { name: 'Rust standard library', texts: [stored('rust-mit'), stored('apache-2.0')] },
    { name: 'Microsoft WebView2 loader', texts: [stored('webview2')] },
  ]
  if (gnu)
    parts.push(
      { name: 'MinGW-w64 runtime', texts: [stored('mingw-w64-runtime')] },
      { name: 'GCC runtime library', texts: [stored('gcc-exception-3.1'), stored('gpl-3.0')] },
    )
  const bare = parts.filter((p) => !p.texts.length).map((p) => p.name)
  if (bare.length) throw Error('No license text was found for: ' + bare.join(', '))

  // Many parts share one text word for word. It is printed once, below all their names.
  const groups = new Map()
  for (const p of parts)
    for (const text of new Set(p.texts)) {
      const key = text.replace(/\s+/g, ' ')
      if (!groups.has(key)) groups.set(key, { text, names: new Set() })
      groups.get(key).names.add([p.name, p.version].filter(Boolean).join(' '))
    }
  const line = '='.repeat(78)
  const list = parts.map((p) =>
    ['-', p.name, p.version, p.license && '· ' + p.license.replace(/^\((.*)\)$/, '$1')]
      .filter(Boolean)
      .join(' '),
  )
  return [
    'UsFlix',
    'Created by Minarul Hoque. Copyright (c) 2026 Minarul Hoque.',
    '',
    'UsFlix contains the parts below, made by others. Thank you to everybody who made them.',
    'Each part keeps its own license. The terms for UsFlix itself are in LICENSE.txt.',
    '',
    ...new Set(list),
    '',
    'Parts under the MPL-2.0 are used unchanged. Their source code is at',
    'https://crates.io/crates/ followed by the name of the part.',
    '',
    'vcruntime140.dll is part of the Microsoft Visual C++ Runtime. (c) Microsoft Corporation.',
    'All rights reserved. It is included unchanged, under the Microsoft Software License Terms.',
    '',
    ...[...groups.values()].flatMap(({ names, text }) => [line, ...names, line, '', text, '', '']),
  ]
    .join('\n')
    .replaceAll('\n', '\r\n')
}
