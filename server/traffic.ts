import type { IncomingMessage, Server } from 'node:http'
import type { Socket } from 'node:net'
import type { DatabaseSync } from 'node:sqlite'
import { FREE, type Budget, type Usage } from '../shared/desk.ts'
import { attempt } from './history.ts'

export { FREE }
export const budgets = [0, 1, 5, 20, 100] as const
const month = (now: number) => new Date(now).toISOString().slice(0, 7)

// Estimates how much of the monthly ngrok allowance this PC has used. ngrok counts what it sends
// to phones and also what it sends to this PC, so both directions count here. Other programs and
// other PCs with the same ngrok account are not included.
export class Traffic {
  budget: Budget = 1
  room = { bytes: 0, requests: 0 }
  private total = { bytes: 0, requests: 0 }
  private month: string
  private saved = 0
  // Open connections from ngrok, with what was already counted.
  private open = new Map<Socket, number>()
  constructor(
    private db: DatabaseSync,
    now = Date.now(),
  ) {
    db.exec(
      'CREATE TABLE IF NOT EXISTS traffic (month TEXT PRIMARY KEY, bytes INTEGER NOT NULL, requests INTEGER NOT NULL)',
    )
    this.month = month(now)
    this.read()
    const budget = Number(
      db.prepare("SELECT value FROM profile WHERE name = 'budget'").get()?.value ?? 1,
    )
    if (budgets.includes(budget as Budget)) this.budget = budget as Budget
  }
  private read() {
    const row = this.db.prepare('SELECT bytes, requests FROM traffic WHERE month = ?').get(this.month)
    this.total = { bytes: Number(row?.bytes ?? 0), requests: Number(row?.requests ?? 0) }
  }
  // Counts whole connections, so headers, live messages and compression are all included.
  watch(server: Server, throughNgrok: (req: IncomingMessage) => boolean) {
    const seen = (req: IncomingMessage) => {
      if (!throughNgrok(req)) return
      this.total.requests++
      this.room.requests++
      const { socket } = req
      if (this.open.has(socket)) return
      this.open.set(socket, 0)
      socket.once('close', () => {
        this.count(socket)
        this.open.delete(socket)
      })
    }
    server.on('request', seen)
    server.on('upgrade', seen)
  }
  private count(socket: Socket) {
    const now = socket.bytesRead + socket.bytesWritten,
      fresh = now - (this.open.get(socket) ?? now)
    this.open.set(socket, now)
    this.add(fresh)
  }
  add(bytes: number, requests = 0) {
    this.total.bytes += bytes
    this.total.requests += requests
    this.room.bytes += bytes
    this.room.requests += requests
  }
  // Another UsFlix folder brought its own count.
  refresh() {
    const { bytes, requests } = this.total
    this.read()
    this.total = {
      bytes: Math.max(bytes, this.total.bytes),
      requests: Math.max(requests, this.total.requests),
    }
  }
  // A new room, with the same month.
  begin() {
    this.measure()
    this.room = { bytes: 0, requests: 0 }
  }
  private measure(now = Date.now()) {
    for (const socket of this.open.keys()) this.count(socket)
    if (month(now) === this.month) return
    this.save()
    this.month = month(now)
    this.read()
  }
  save() {
    const { bytes, requests } = this.total
    if (bytes === this.saved) return
    if (
      attempt(() =>
        this.db
          .prepare('INSERT OR REPLACE INTO traffic VALUES (?,?,?)')
          .run(this.month, Math.round(bytes), requests),
      )
    )
      this.saved = bytes
  }
  tune(budget: Budget) {
    this.budget = budget
    attempt(() =>
      this.db.prepare("INSERT OR REPLACE INTO profile VALUES ('budget', ?)").run(String(budget)),
    )
  }
  view(now = Date.now()): Usage {
    this.measure(now)
    const { bytes, requests } = this.total,
      // Only the free plan stops at a number of requests.
      part = this.budget
        ? Math.max(bytes / (this.budget * 1e9), this.budget === 1 ? requests / FREE.requests : 0)
        : 0
    return {
      ...{ bytes, requests, budget: this.budget, part },
      level: part >= 1 ? 'over' : part >= 0.9 ? 'high' : part >= 0.75 ? 'near' : '',
      room: { ...this.room },
    }
  }
}
