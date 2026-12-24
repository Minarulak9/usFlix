// The Windows app starts this server and owns it. They speak through the pipes between them, one
// JSON object per line, so no other program on this PC can ask for the PIN or the link.
import { createInterface } from 'node:readline'

export const owned = process.env.USFLIX_OWNER === '1'
export type Status = {
  open: boolean
  people: number
  copies: number
  sharing: boolean
  watching: boolean
}
// What the tray menu can ask for.
export type Wish = 'link' | 'pin' | 'pause' | 'end' | 'quit'
type News =
  | { ev: 'ready'; desk: string; room: string }
  | ({ ev: 'status' } & Status)
  | { ev: 'link' | 'pin'; text: string }
  // The app opens these itself. What this server starts ends with it, and a browser must not.
  | { ev: 'open'; text: string }
  | { ev: 'gifs' }

export function tell(news: News) {
  if (owned) process.stdout.write(JSON.stringify(news) + '\n')
}
export function obey(run: (wish: Wish) => void, status: () => Status) {
  if (!owned) return
  const wishes = ['link', 'pin', 'pause', 'end', 'quit']
  createInterface({ input: process.stdin })
    .on('line', (line) => {
      if (wishes.includes(line)) run(line as Wish)
    })
    // The app is gone, even after a crash. Nothing may go on without it.
    .on('close', () => run('quit'))
  process.stdout.on('error', () => {})
  let last = ''
  setInterval(() => {
    const now = status(),
      text = JSON.stringify(now)
    if (text === last) return
    last = text
    tell({ ev: 'status', ...now })
  }, 500).unref()
}
