// Websites that can carry a movie to the friends. The host uploads there and pastes the link here.
// The limits were checked on the sites' own pages in December 2026. Others are not promised.
export const sites = [
  {
    id: 'swisstransfer',
    name: 'SwissTransfer',
    url: 'https://www.swisstransfer.com/',
    note: 'Up to 50 GB, no account',
    most: 50e9,
    hosts: ['swisstransfer.com'],
  },
  {
    id: 'mega',
    name: 'MEGA',
    url: 'https://mega.io/',
    note: 'Account needed. Big downloads may pause',
    most: 0,
    hosts: ['mega.nz', 'mega.io'],
  },
  {
    id: 'drive',
    name: 'Google Drive',
    url: 'https://drive.google.com/',
    note: 'Uses your Google storage',
    most: 0,
    hosts: ['drive.google.com'],
  },
  {
    id: 'mediafire',
    name: 'MediaFire',
    url: 'https://www.mediafire.com/',
    note: 'Up to 5 GB, account needed',
    most: 5e9,
    hosts: ['mediafire.com'],
  },
  {
    id: 'gofile',
    name: 'Gofile',
    url: 'https://gofile.io/',
    note: 'Keeps files only for a while',
    most: 0,
    hosts: ['gofile.io'],
  },
  {
    id: 'filepizza',
    name: 'FilePizza',
    url: 'https://file.pizza/',
    note: 'Straight from your browser. Keep its tab open',
    most: 0,
    hosts: ['file.pizza'],
  },
] as const
export type Site = (typeof sites)[number]

export const LINK_LIMIT = 2000
// Friends open this link, so only an ordinary web address gets through.
export function readLink(text: unknown): { link: string } | { error: 'link' | 'start' } {
  if (typeof text !== 'string') return { error: 'link' }
  const typed = text.trim()
  if (!typed || typed.length > LINK_LIMIT || /\s/.test(typed)) return { error: 'link' }
  let url: URL
  try {
    // Some browsers copy an address without its beginning.
    url = new URL(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : 'https://' + typed)
  } catch {
    return { error: 'link' }
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    !/\.[a-z][a-z\d-]*$/i.test(url.hostname)
  )
    return { error: 'link' }
  // The page for uploading, not the link to the movie.
  if (url.pathname === '/' && !url.search && url.hash.length < 2) return { error: 'start' }
  // The part after # stays, because MEGA keeps the key of the file there.
  return url.href.length > LINK_LIMIT ? { error: 'link' } : { link: url.href }
}
// The name that people know, or else the plain address.
export function siteName(link: string) {
  const host = new URL(link).hostname.replace(/^www\./, '')
  return (
    sites.find((s) => s.hosts.some((h: string) => host === h || host.endsWith('.' + h)))?.name ?? host
  )
}
