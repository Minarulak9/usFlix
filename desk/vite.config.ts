import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const about = (path: string) => JSON.parse(read(path))
// Read from the installed packages, so the list in the app cannot go out of date.
const notices = [...Object.keys(about('package.json').dependencies), 'tailwindcss'].map((name) => {
  const { version, license } = about('node_modules/' + name + '/package.json')
  return { name, version, license: String(license).replace(/^\((.*)\)$/, '$1') }
})
// A Go module has no license field. Its LICENSE file is MIT.
const pion = read('helper/go.mod').match(/github\.com\/pion\/webrtc\/v\d+ v(\S+)/)?.[1]
if (pion) notices.push({ name: 'Pion WebRTC', version: pion, license: 'MIT' })

export default {
  plugins: [tailwindcss()],
  define: { __NOTICES__: JSON.stringify(notices) },
  build: { target: 'es2022' },
}
