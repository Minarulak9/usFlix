// What the private dashboard on the PC sees. Guests never receive any of this.
import type { Caller, Film, Person, Settings, Timeline } from './room.js'

export type DeskFilm = Film & {
  suggested: string
  video: string
  audio: string
  width: number
  height: number
  problem: '' | 'fragmented' | 'damaged' | 'unsupported' | 'unknown'
  // Whether the file is still where it was.
  status: 'ok' | 'missing' | 'changed'
  // Plays the file on this PC only.
  url: string
}
export type Copy = {
  id: string
  name: string
  state: 'waiting' | 'connecting' | 'sending' | 'done'
  // From 0 to 1, as that device reports it.
  got: number
  // Bytes per second.
  speed: number
}
export type Place = {
  id: string
  title: string
  duration: number
  seconds: number
  updated: number
}
// Gigabytes of ngrok data in a month. Zero means that the host does not want to be warned.
export type Budget = 0 | 1 | 5 | 20 | 100
// The free ngrok plan, checked in December 2026.
export const FREE = { bytes: 1e9, requests: 20000 }
// An estimate of what UsFlix on this PC used this month.
export type Usage = {
  bytes: number
  requests: number
  budget: Budget
  // How much of the budget is gone, from 0 up.
  part: number
  level: '' | 'near' | 'high' | 'over'
  room: { bytes: number; requests: number }
}
// What came from an older UsFlix folder.
export type Brought = { places: number; surprises: number; gifs: number; key: boolean }
export type DeskView = {
  // Shown in the window of the Windows app, not in a browser.
  app: boolean
  version: string
  remote: string
  running: boolean
  status: string
  key: boolean
  // Whether the Windows file window is available.
  picker: boolean
  hostName: string
  invite: { link: string; qr: string; expires: number }
  pin: string
  locked: boolean
  approval: boolean
  // Somebody guessed too often, so the PIN stopped working.
  guarded: boolean
  waiting: { id: string; name: string }[]
  phone: { link: string; qr: string; expires: number } | null
  film: DeskFilm | null
  people: Person[]
  clock: Timeline
  // The server's time, for showing the position between two updates.
  now: number
  reason: string
  resume: number
  settings: Settings
  share: {
    // Whether this PC has the part that sends movies.
    available: boolean
    on: boolean
    problem: string
    // Megabits per second for everybody together. Zero means no limit.
    limit: number
    atOnce: number
    // Megabits per second kept free for the call.
    reserved: number
    copies: Copy[]
  }
  call: Caller[]
  // Devices that are too slow to draw this movie.
  struggling: string[]
  // Bytes of photos, GIFs and voice messages that went through ngrok. Full means they stopped there.
  extras: { used: number; full: boolean }
  traffic: Usage
  // The disk is full or broken, so places and plans are not saved right now.
  unsaved: boolean
  places: Place[]
  gifs: { ready: number; skipped: string[] }
}
/* Requests of the dashboard. All are POST with JSON and answer 204 unless noted.
   Errors answer { error: string } with 400 (invalid) or 409 (not possible now).
   /action/connect | end | quit
   /key {key}                      empty forgets it
   /name {name}                    the host's display name
   /film/pick                      200 {picked: boolean}, 409 {error: 'busy'}, 501 {error: 'unavailable' | 'failed'}
   /film/path {path}               for a PC without the file window
                                   both: 400 {error: 'missing'|'denied'|'empty'|'folder'|'failed'}
   /film/title {title}
   /film/link {link}               a download page for the friends, empty removes it
                                   400 {error: 'link' | 'start'}
   /film/measure {version, duration}  from the preview, when the file does not say its length
   /film/remove
   /settings {control?, approval?, locked?, call?, extras?}
   /traffic {budget}               gigabytes per month for the warnings, 0 for none
   /diagnostics                    GET, a report without names, links, files or messages
   /share {on?, limit?, atOnce?}   sends the movie to whoever asks, 409 {error: 'unready'}
   /invite                         new link and PIN, the old ones stop working
   /pin                            new PIN only
   /people/:id/admit | refuse | remove
   /pc {remote?}                   200 {link}, opens the host's own view on this PC
   /pc/open                        the same in the browser of this PC, for the Windows app
   /gifs/open                      shows the GIF folder
   /bring {path, key}              200 Brought, 400 {error: 'missing' | 'same' | 'failed'}, 409 {error: 'playing'}
   /phone                          new single-use code for the host's phone
   /command {action, pos?, speed?, partial?, rev}   200 Outcome
   /places/clear                   forgets every saved position
   /places/:id/remove */
