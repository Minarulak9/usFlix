import { useSyncExternalStore } from 'react'
import type { DeskView } from '../shared/desk'
import type { Command, Film, Outcome, State } from '../shared/room'
import { isHost } from '../shared/room'
import { explain } from './words'

export type Question = { title: string; text: string; yes: string; run: () => unknown }
type Snapshot = {
  view?: DeskView
  // Several updates in a row failed.
  lost: boolean
  // The host quit on purpose.
  closed: boolean
  notice: string
  // Asked again at every update, so a confirmation never describes an old situation.
  question?: (view: DeskView) => Question | null
}
export type Answer = { ok: boolean; status: number; error: string; data?: any }

let state: Snapshot = { lost: false, closed: false, notice: '' }
const listeners = new Set<() => void>()
function set(change: Partial<Snapshot>) {
  state = { ...state, ...change }
  for (const tell of listeners) tell()
}
const subscribe = (tell: () => void) => {
  listeners.add(tell)
  return () => listeners.delete(tell)
}
export const useDesk = () => useSyncExternalStore(subscribe, () => state)
export const now = () => Date.now() + offset
export const ask = (question?: Snapshot['question']) => set({ question })

let clear = 0
export function say(notice: string) {
  clearTimeout(clear)
  set({ notice })
  if (notice) clear = window.setTimeout(() => set({ notice: '' }), 9000)
}

let turn = 0,
  timer = 0,
  fails = 0,
  offset = 0
export async function refresh() {
  if (state.closed) return
  clearTimeout(timer)
  // Only the newest request may change the page.
  const mine = ++turn,
    sent = Date.now()
  let view: DeskView | undefined
  try {
    const r = await fetch('/room', { signal: AbortSignal.timeout(8000) })
    if (r.ok) view = await r.json()
  } catch {}
  if (mine !== turn || state.closed) return
  timer = window.setTimeout(refresh, document.hidden ? 5000 : 1000)
  if (view) {
    fails = 0
    offset = view.now - (sent + Date.now()) / 2
    set({ view, lost: false })
  } else if (++fails >= 3) set({ lost: true, question: undefined })
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refresh()
})

// Finishes after the page shows the result.
export async function post(path: string, body?: object): Promise<Answer> {
  let answer: Answer = { ok: false, status: 0, error: 'offline' }
  try {
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
    const data = r.status === 204 ? undefined : await r.json().catch(() => undefined)
    answer = { ok: r.ok, status: r.status, error: r.ok ? '' : (data?.error ?? 'failed'), data }
  } catch {}
  await refresh()
  return answer
}
// For buttons without their own place for a problem.
export async function act(path: string, body?: object) {
  const answer = await post(path, body)
  say(answer.ok ? '' : explain(answer.error))
  return answer.ok
}
export async function command(action: Command['action'], more: Partial<Command> = {}) {
  const { ok, error, data } = await post('/command', { action, rev: state.view!.clock.rev, ...more })
  const outcome: Outcome = data ?? { error: 'invalid' }
  const problem = ok ? ('error' in outcome ? outcome.error : '') : error
  // The page has just been updated, so the host sees what changed.
  say(problem && problem !== 'stale' ? explain(problem) : '')
  return !problem
}
export async function quit() {
  const { ok, error } = await post('/action/quit')
  if (ok) set({ closed: true, question: undefined })
  else say(explain(error))
}

// The room's movie. The dashboard does not hear about one that the host chose on their own
// device, but that device's file says enough to show who is ready.
export function movieOf(view: DeskView): Film | null {
  if (view.film) return view.film.duration ? view.film : null
  const own = view.people.find((p) => isHost(p) && p.file && (p.ready || view.clock.started))
  return own ? { ...own.file!, version: '', title: '', source: 'device' } : null
}
export const stateOf = (view: DeskView): State => ({ ...view, film: movieOf(view) })
