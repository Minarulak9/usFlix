import type { DeskFilm } from '../shared/desk'
import type { Person } from '../shared/room'

const problems: Record<string, string> = {
  offline: 'UsFlix did not answer. Check that it is still open.',
  missing: 'UsFlix cannot find that file. Check the path, or connect the drive again.',
  denied:
    'Windows does not let UsFlix open that file. Close other programs that use it, or copy it to another folder.',
  empty: 'That file is empty. Check that its download finished.',
  folder: 'That is a folder. Choose the movie file inside it.',
  busy: 'The file window is already open. Look for it behind this one.',
  unready: 'Nobody is ready to watch yet.',
  waiting: 'Somebody just stopped being ready. Check the list, then start again.',
  full: 'The room is full. Remove somebody first.',
  gone: 'That person is no longer here.',
  key: 'Save your ngrok key first.',
  running: 'End the room first. Then you can change the key.',
  link: 'That is not a complete link. Copy the whole address, starting with https://.',
  start: 'That is only the start page of the site. Copy the download link of your movie there.',
  playing: 'End the room first.',
}
export const explain = (error: string) => problems[error] ?? 'That did not work. Please try again.'

const videos: Record<string, string> = {
  avc1: 'H.264',
  avc3: 'H.264',
  hvc1: 'HEVC (H.265)',
  hev1: 'HEVC (H.265)',
  dvh1: 'Dolby Vision',
  dvhe: 'Dolby Vision',
  av01: 'AV1',
  vp09: 'VP9',
  mp4v: 'MPEG-4',
}
const sounds: Record<string, string> = {
  mp4a: 'AAC',
  'ac-3': 'Dolby Digital (AC-3)',
  'ec-3': 'Dolby Digital Plus',
  Opus: 'Opus',
  fLaC: 'FLAC',
  dtsc: 'DTS',
}
const videoName = (codec: string) => videos[codec.split('.')[0]] ?? codec
const soundName = (codec: string) =>
  /^mp4a\.(69|6b)$/i.test(codec) ? 'MP3' : (sounds[codec.split('.')[0]] ?? codec)
export const facts = (film: DeskFilm) =>
  [
    film.width && film.height ? film.width + ' × ' + film.height : '',
    film.bytes >= 1e8 ? (film.bytes / 1e9).toFixed(1) + ' GB' : Math.ceil(film.bytes / 1e6) + ' MB',
    film.video && videoName(film.video) + ' video',
    film.audio && soundName(film.audio) + ' sound',
  ].filter(Boolean)

export type Preview = '' | 'error' | 'dark' | 'silent'
const advice = 'Use an MP4 with H.264 video and AAC sound. It works on all phones.'
// The most important problem comes first. Later ones usually have the same cause.
export function warning(film: DeskFilm, preview: Preview) {
  if (film.status === 'missing')
    return 'UsFlix cannot find the file any more. Connect its drive again, or choose the movie again.'
  if (film.status === 'changed')
    return 'The file has changed since you chose it. Choose the movie again.'
  if (film.problem === 'damaged')
    return 'This file is damaged or incomplete. Check that its download finished, or use another copy.'
  if (preview === 'error')
    return 'This PC cannot play the movie, so phones may not play it either. ' + advice
  if (preview === 'dark') return 'The movie shows no picture here. ' + advice
  if (film.video && !/^avc[13]\./.test(film.video))
    return videoName(film.video) + ' video does not play on every phone. ' + advice
  // Phones have to draw every picture themselves. Beyond this, many cannot do it in time.
  const rate = film.duration ? (film.bytes * 8) / film.duration / 1e6 : 0
  if (film.width * film.height > 1920 * 1200)
    return `This movie is ${film.width} × ${film.height}. It can stutter on phones. A 1080p copy plays smoothly on all of them.`
  if (rate > 30)
    return `This file needs ${Math.round(rate)} Mbit for every second, which can stutter on older phones. A smaller 1080p copy is safer.`
  // These H.264 profiles store more colour than phones can decode.
  if (/^avc[13]\.(6e|7a|f4)/i.test(film.video))
    return 'This kind of H.264 video (10-bit or 4:2:2) does not play on most phones. ' + advice
  if (film.audio && !/^mp4a\.40\./.test(film.audio))
    return soundName(film.audio) + ' sound does not play on every phone. ' + advice
  if (film.video && !film.audio) return 'UsFlix found no sound in this file.'
  if (preview === 'silent') return 'No sound is coming from this movie here. ' + advice
  if (film.problem === 'fragmented')
    return 'This MP4 is saved in many small parts. Some phones may not skip well in it. An ordinary MP4 is safer.'
  if (film.problem) return 'UsFlix cannot tell whether phones can play this file. ' + advice
  return ''
}

// The host's own devices all have the host's name.
export const called = (p: Person) =>
  p.seat === 'pc' ? 'this PC' : p.seat === 'phone' ? 'your phone' : p.name
export const names = (list: string[]) =>
  list.length > 3
    ? list.length + ' people'
    : new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(list)
export const people = (n: number) => (n === 1 ? '1 person' : n + ' people')

export const invitation = (link: string, pin: string, title: string, share: boolean) =>
  `Join my movie night on UsFlix.${title ? ` We are watching “${title}”.` : ''}

${link}
PIN: ${pin}

If you see a page from ngrok, tap Visit Site. If the room then says that the link is not complete, open the link above once more. ${
    share
      ? 'You can download the movie in the room. Come a little earlier and use Wi-Fi if you can.'
      : 'Have the same movie file ready on your phone.'
  }`

// Finds the room link in a link or a whole message.
export function findRoom(text: string): { link: string } | { error: string } {
  let own = false
  for (const [found] of text.matchAll(/https:\/\/[^\s<>"'“”]+/gi)) {
    const [, start, host, token] =
      found.match(/^(https:\/\/[^#]+#)(host-)?([0-9a-f]{64})(?![0-9a-z])/i) ?? []
    if (!token || !URL.canParse(start)) continue
    if (host) own = true
    else return { link: start + token }
  }
  return {
    error: own
      ? 'This link connects the host’s own phone. Ask the host for the invitation instead.'
      : 'There is no UsFlix link in this text. Copy the whole invitation and paste it again.',
  }
}

export function when(time: number) {
  const days = Math.round(
    (new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 864e5,
  )
  return days < 1
    ? 'today'
    : days === 1
      ? 'yesterday'
      : new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
}
export const ending =
  'Everybody is disconnected, and the chat and links are cleared. You then choose the movie again. Your place in the movie is saved.'
