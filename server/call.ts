import { randomBytes } from 'node:crypto'
import { CAMERAS, type Caller } from '../shared/room.ts'
import type { Engine, Event } from './helper.ts'

type Place = Caller & { peer: string; joined: boolean; route?: Event['route'] }

// The one optional call of a room. Sound and pictures travel through the helper on this PC, never
// through this server or ngrok. Nothing here is kept.
export class Call {
  private places = new Map<string, Place>()
  private engine: Engine
  private changed: () => void
  constructor(engine: Engine, changed: () => void) {
    this.engine = engine
    this.changed = changed
    engine.listen(this.heard, () => this.end())
  }
  get people(): Caller[] {
    return [...this.places.values()]
      .filter((p) => p.joined)
      .map(({ id, mic, camera }) => ({ id, mic, camera }))
  }
  // For the report on the dashboard.
  report() {
    return [...this.places.values()].map(({ id, mic, camera, joined, route }) => ({
      ...{ id, joined, mic, camera, route: route ?? null },
    }))
  }
  async join(id: string, sdp: string): Promise<{ sdp: string } | { error: string }> {
    this.leave(id)
    const place: Place = {
      ...{ id, mic: false, camera: false, joined: false },
      peer: randomBytes(16).toString('hex'),
    }
    this.places.set(id, place)
    try {
      const answer = await this.engine.get().answer(place.peer, 'call', id, sdp)
      if (this.places.get(id) === place) return { sdp: answer }
      // Left, or the host ended calls, while the two sides were being introduced.
      this.engine.close(place.peer)
    } catch {
      if (this.places.get(id) === place) this.places.delete(id)
    }
    return { error: 'failed' }
  }
  // Tells the others what somebody turned on. Returns a problem or null.
  change(id: string, change: any) {
    const place = this.places.get(id)
    if (!place || !change || typeof change !== 'object') return 'gone'
    const { mic = place.mic, camera = place.camera } = change
    if (typeof mic !== 'boolean' || typeof camera !== 'boolean') return 'invalid'
    const cameras = [...this.places.values()].filter((p) => p !== place && p.camera).length
    if (camera && cameras >= CAMERAS) return 'cameras'
    if (mic === place.mic && camera === place.camera) return null
    Object.assign(place, { mic, camera })
    this.changed()
    return null
  }
  leave(id: string) {
    const place = this.places.get(id)
    if (!place) return
    this.places.delete(id)
    this.engine.close(place.peer)
    if (place.joined) this.changed()
  }
  end() {
    for (const { peer } of this.places.values()) this.engine.close(peer)
    const some = this.places.size > 0
    this.places.clear()
    if (some) this.changed()
  }
  private heard = (e: Event) => {
    if (e.ev !== 'state' || !e.peer) return
    const place = [...this.places.values()].find((p) => p.peer === e.peer)
    if (!place || e.state === 'interrupted') return
    if (e.state !== 'connected') return this.leave(place.id)
    if (place.joined) return
    place.joined = true
    place.route = e.route
    this.changed()
  }
}
