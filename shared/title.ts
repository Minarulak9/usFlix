// Movie files are often named like "Quiet.Harbour.2017.1080p.BluRay.x265-Group". People should
// see "Quiet Harbour (2017)" instead. A name that somebody wrote by hand stays as it is.
const tag =
  /^(\d{3,4}[pi]|4k|uhd|\d{1,2}bit|bluray|blu-ray|bdrip|brrip|web|web-?dl|web-?rip|hdrip|hdtv|hdcam|dvdrip|dvd|remux|x26[45]|h26[45]|hevc|avc|av1|xvid|aac.*|ac3|dts.*|ddp?\d.*|10bits?|hdr\d*|proper|repack|extended|unrated)$/i
const YEAR = /^\(?((?:19|20)\d\d)\)?$/
export function neat(name: string) {
  const plain = name.replace(/\s+/g, ' ').trim()
  // Dots between words instead of spaces are the sign of such a name.
  const dotted = !plain.includes(' ') && /[._].*[._]/.test(plain)
  const words = plain.replace(dotted ? /[._\s]+/g : /[_\s]+/g, ' ').split(' ')
  const end = words.findIndex((w, i) => i > 0 && tag.test(w.replace(/^[[(]|[\])]$|-.*$/g, '')))
  if (!dotted && end < 0) return plain
  const known = end < 0 ? words : words.slice(0, end),
    episode = known.findIndex((w) => /^s\d+e\d+/i.test(w))
  if (episode > 0) return known.slice(0, episode + 1).join(' ')
  const at = known.findLastIndex((w, i) => i > 0 && YEAR.test(w))
  if (at < 0) return known.join(' ').replace(/[ [(-]+$/, '') || plain
  return known.slice(0, at).join(' ') + ' (' + known[at].match(YEAR)![1] + ')'
}
