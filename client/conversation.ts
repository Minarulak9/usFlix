import type { Socket } from 'socket.io-client'
import {
  HISTORY_LIMIT,
  type Draft,
  type Emoji,
  type Log,
  type Message,
  type Picture,
  type Reaction,
  type Receipt,
  type Role,
} from '../shared/room.js'

export type Content = { text?: string; gif?: string; photo?: Picture }
export type Entry = Message & { status?: 'pending' | 'failed' }

// Unsent messages stay here with a fixed ID. A retry after a lost reply reuses that ID,
// so the server can recognize it instead of posting twice.
export class Conversation {
  private log: Message[] = []
  private outbox: { draft: Draft; entry: Entry }[] = []
  private epoch = ''
  private synced = false
  private sending = false
  private wait?: number
  constructor(
    private socket: Socket,
    private role: Role,
    private changed: (entries: Entry[]) => void,
    private live: (message: Message) => void,
    react: (reaction: Reaction) => void,
  ) {
    socket.on('messages', (log: Log) => {
      // A new epoch means the room or the partner changed. Unsent words were not for them.
      if (this.epoch && this.epoch !== log.epoch) this.outbox = []
      this.epoch = log.epoch
      this.log = log.items
      this.settle(log.items.map((m) => m.id))
      this.synced = true
      this.pump()
    })
    socket.on('message', (message: Message) => this.receive(message))
    socket.on('reaction', react)
    socket.on('disconnect', (reason) => {
      this.synced = false
      if (reason === 'io server disconnect') {
        this.log = []
        this.outbox = []
        this.publish()
      }
    })
  }
  private publish() {
    this.changed([...this.log, ...this.outbox.map((o) => o.entry)])
  }
  private settle(ids: string[]) {
    this.outbox = this.outbox.filter((o) => !ids.includes(o.entry.id))
    this.publish()
  }
  // The broadcast and the reply carry the same message and can arrive in either order.
  private receive(message: Message) {
    const known = this.log.some((m) => m.id === message.id)
    if (!known) this.log = [...this.log, message].slice(-HISTORY_LIMIT)
    this.settle([message.id])
    if (!known) this.live(message)
  }
  send(content: Content) {
    if (this.outbox.length >= 20) return false
    const id = crypto.randomUUID()
    const entry: Entry = {
      id: this.role + '-' + id,
      role: this.role,
      time: Date.now(),
      text: content.text ?? '',
      gif: content.gif,
      photo: content.photo,
      status: 'pending',
    }
    this.outbox = [...this.outbox, { draft: { id, ...content, photo: content.photo?.id }, entry }]
    this.publish()
    this.pump()
    return true
  }
  // Floating reactions are only worth sending in the moment, so they are never queued.
  react(emoji: Emoji) {
    if (!this.synced) return false
    this.socket.emit('react', emoji)
    return true
  }
  retry = (id: string) => {
    this.mark(id, 'pending')
    this.pump()
  }
  discard = (id: string) => this.settle([id])
  private mark(id: string, status: 'pending' | 'failed') {
    this.outbox = this.outbox.map((o) =>
      o.entry.id === id ? { ...o, entry: { ...o.entry, status } } : o,
    )
    this.publish()
  }
  private pump() {
    if (this.sending || !this.synced) return
    const next = this.outbox.find((o) => o.entry.status === 'pending')
    if (!next) return
    const { id } = next.entry
    this.sending = true
    this.socket.timeout(5000).emit('chat', next.draft, (err: unknown, receipt?: Receipt) => {
      this.sending = false
      if (err || !receipt) {
        // After a dropped connection the message goes out again once the room is back.
        if (this.socket.connected) this.mark(id, 'failed')
      } else if ('message' in receipt) {
        // Skip a reply that belongs to a conversation cleared in the meantime.
        if (this.outbox.some((o) => o.entry.id === id)) this.receive(receipt.message)
      } else if (receipt.error === 'busy') {
        clearTimeout(this.wait)
        this.wait = window.setTimeout(() => this.pump(), 1500)
        return
      } else this.mark(id, 'failed')
      this.pump()
    })
  }
  close() {
    clearTimeout(this.wait)
    this.synced = false
  }
}
