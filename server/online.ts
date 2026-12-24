import { explain, LIMIT, OFFLINE, openAddress, visit } from './address.js'

const pause = (ms: number) => new Promise((next) => setTimeout(next, ms))

// The room's public address, from the first attempt until it is closed.
export class Online {
  remote = ''
  status = ''
  private address?: ReturnType<typeof openAddress>
  constructor(
    private local: string,
    // Something only this server answers, so it recognizes itself from outside.
    private proof: string,
    private opened: () => void,
    private noted: (what: 'ngrok dropped' | 'ngrok back' | 'ngrok failed') => void = () => {},
  ) {}
  get running() {
    return !!this.address
  }
  close(status = '') {
    const current = this.address
    this.address = undefined
    this.remote = ''
    this.status = status
    current?.close()
  }
  async connect(key: string) {
    if (this.address) return
    const mine = (this.address = openAddress(this.local, key, () => void dropped()))
    const current = () => mine === this.address
    const fail = (problem: string) => {
      if (!current()) return
      this.noted('ngrok failed')
      this.close(problem)
    }
    // ngrok reconnects by itself and keeps the same address, so the room stays open meanwhile.
    let drops = 0
    const dropped = async () => {
      if (!current() || !this.remote || ++drops > 1) return
      this.noted('ngrok dropped')
      this.status = 'The internet connection dropped. Reconnecting by itself. Your link stays the same.'
      while (current()) {
        const before = drops
        const result = await visit(this.remote, this.proof)
        if (!current()) return
        if (result === 'works' && drops === before) {
          drops = 0
          this.status = ''
          this.noted('ngrok back')
          return
        }
        if (result === 'limit') this.status = LIMIT
        await pause(3000)
      }
    }
    this.status = 'Connecting to ngrok…'
    const patience = setTimeout(() => fail(OFFLINE), 45000).unref()
    let url: string
    try {
      url = await mine.url
    } catch (err) {
      return fail(explain(err))
    } finally {
      clearTimeout(patience)
    }
    if (!current()) return
    this.status = 'Checking that guests can open your address…'
    for (const end = Date.now() + 20000; ; await pause(1000)) {
      if (!current()) return
      const result = await visit(url, this.proof)
      if (!current()) return
      if (result === 'works') break
      if (result === 'limit') return fail(LIMIT)
      if (Date.now() > end)
        return fail(
          'ngrok connected, but your address did not open. Wait a minute, then open the room again.',
        )
    }
    this.opened()
    this.remote = url
    this.status = ''
  }
}
