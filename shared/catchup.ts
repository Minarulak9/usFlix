// Decides how one device catches up with the room. Catching up is not free: a jump makes a phone
// decode everything since the last full picture, which can take longer than the gap it closes, and
// on iPhones every change of the speed stops the picture for a moment (WebKit bug 163433). So
// this waits for a lasting gap, aims ahead by what a jump costs here, and lets the picture rest.

// Gaps in seconds of real time.
const SMALL = 0.15,
  CLOSED = 0.04,
  LARGE = 1.2,
  // Without small speed changes, a jump has to come a little earlier.
  LARGE_STEADY = 0.6,
  // Nobody meant to be this far away, for example after a phone was locked.
  LOST = 4
// Looks in a row, so that one hiccup changes nothing.
const LASTING = 3
const REST = 2000,
  LONGEST_REST = 90000
// A start may be this inexact, because a jump at the start would only make it later.
export const START = 0.3

export class CatchUp {
  // How long a jump takes on this device, in seconds. Learned from every jump.
  cost = 0.25
  // Jumps in a row that did not bring this device close enough.
  misses = 0
  private far = 0
  private near = 0
  private factor = 1
  private landing = 0
  private restUntil = 0
  // Somebody just changed the place, so the picture was interrupted anyway and may settle at once.
  private settling = false
  private learning = true
  private steady: boolean
  constructor(steady = false) {
    this.steady = steady
  }
  // Another place, so earlier looks mean nothing. What was learned about this device stays.
  reset() {
    this.far = this.near = this.landing = 0
    this.settling = false
    this.factor = 1
  }
  // A jump began. The place to aim for is the shared one plus this many seconds. Asked means that
  // somebody wanted another place. Waiting for a download says nothing about later jumps, so
  // then there is nothing to learn.
  jumped(now: number, asked = false, learning = true) {
    this.reset()
    this.settling = asked
    this.learning = learning
    this.landing = 2
    this.restUntil = asked ? 0 : now + Math.min(LONGEST_REST, REST * 2 ** this.misses)
    return this.cost
  }
  // Called regularly while the picture moves. A positive gap means this device is behind.
  look(gap: number, now: number): { jump: boolean; factor: number } {
    const size = Math.abs(gap),
      large = this.steady || this.settling ? LARGE_STEADY : LARGE
    // The second look after a jump shows how well it was aimed. The first one is still settling.
    if (this.landing && --this.landing === 0 && size < 10) {
      if (this.learning) this.cost = Math.max(0, Math.min(5, this.cost + gap))
      if (size < large) {
        this.misses = 0
        this.settling = false
      } else if (!this.settling) {
        this.misses++
        this.far = 0
        this.restUntil = Math.max(this.restUntil, now + Math.min(LONGEST_REST, REST * 2 ** this.misses))
      }
    }
    this.far = size > large ? this.far + 1 : 0
    if (!this.landing && now >= this.restUntil && (this.far >= LASTING || (this.far && size > LOST)))
      return { jump: true, factor: 1 }
    if (this.steady) return { jump: false, factor: 1 }
    // One long change of the speed instead of many short ones.
    if (this.factor !== 1 && (size < CLOSED || gap > 0 !== this.factor > 1)) {
      this.factor = 1
      this.near = 0
    }
    if (this.factor === 1) {
      this.near = size > SMALL ? this.near + 1 : 0
      if (this.near >= LASTING) this.factor = 1 + Math.sign(gap) * (size > 0.25 ? 0.06 : 0.03)
    }
    return { jump: false, factor: this.factor }
  }
}
