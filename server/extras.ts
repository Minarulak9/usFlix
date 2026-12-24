const STEP = 200 * 1024 * 1024
// Photos, GIFs and voice messages travel through ngrok, which has a monthly limit. The movie and
// the group's timing need that connection too, so the extras stop before they can use it up.
export class Extras {
  on = true
  // Bytes that went through ngrok in this room.
  used = 0
  // Turned off here, and not by the host.
  full = false
  private limit = STEP
  constructor(private stopped: () => void = () => {}) {}
  turn(on: boolean) {
    this.on = on
    this.full = false
    if (on && this.used >= this.limit) this.limit = this.used + STEP
  }
  count(bytes: number) {
    this.used += bytes
    if (!this.on || this.used < this.limit) return
    this.on = false
    this.full = true
    this.stopped()
  }
}
