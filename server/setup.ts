// Where this copy of UsFlix lives, and which settings it accepts from outside.
import { existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

// The same file runs from server/ in tests and from dist/server/ in the app.
const here = import.meta.dirname
export const root = resolve(here, basename(dirname(here)) === 'dist' ? '../..' : '..')
export const inside = (...path: string[]) => join(root, ...path)
// The installer puts this file next to the program. A developer's copy does not have it.
export const installed = existsSync(inside('installed.json'))
// These replace parts of the program for tests: the helper, the file window, ngrok and the check
// from outside. An installed copy ignores them, so nobody can slip in another program that way.
export type Stand = 'USFLIX_HELPER' | 'USFLIX_PICK' | 'USFLIX_NGROK' | 'USFLIX_CHECK'
export const stand = (name: Stand) => (installed ? undefined : process.env[name] || undefined)
