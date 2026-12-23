const el = (id) => document.getElementById(id)
const roles = ['host', 'guest']
let last,
  phase = 'loading',
  closed = false,
  changing = false,
  typed = false,
  notice = '',
  noticeEnds = 0,
  timer,
  turn = 0
// Links the copy buttons may use. Empty whenever the matching button is hidden.
let guestLink = '',
  testLink = ''

const pages = {
  setup: ['FIRST TIME ONLY', 'Set up once', 'UsFlix uses a free ngrok account to connect both phones.'],
  idle: [
    'PRIVATE CINEMA',
    'Movie night for two',
    'One click opens a private room and makes a link for each phone.',
  ],
  connecting: [
    'CONNECTING',
    'Opening your room',
    'Your QR code and your partner’s link appear here once they work.',
  ],
  online: ['ROOM OPEN', 'Join on both phones', ''],
  offline: ['NOT RUNNING', 'UsFlix has stopped', ''],
  closed: ['CLOSED', 'Good night', ''],
}
// Writing the same text again would make screen readers repeat it at every refresh.
function say(id, text) {
  if (el(id).textContent !== text) el(id).textContent = text
}
// A problem on this page covers the server's own status for a moment, not forever.
function warn(text) {
  notice = text
  noticeEnds = Date.now() + 12000
}
// Spoken only. Cleared soon after, so nobody finds old news while reading the page.
let spoken
function announce(text) {
  say('announce', text)
  clearTimeout(spoken)
  spoken = setTimeout(() => say('announce', ''), 4000)
}
function show(id, visible) {
  el(id).hidden = !visible
}
function state(id, role, d) {
  const seat = d.seats[role]
  // A phone stays ready for a moment after it drops, so check the connection first.
  const [text, look] = seat.online
    ? [seat.ready ? 'Ready' : 'Joined', 'ok']
    : {
        open: ['Waiting to join', ''],
        joined: ['Offline, will rejoin', 'bad'],
        expired: ['Link expired', 'bad'],
      }[d.invites[role]]
  say(id, text)
  el(id).className = 'state ' + look
}
function enter(next, title = pages[next][1]) {
  const moved = phase !== next
  phase = document.body.dataset.phase = next
  const [mode, , sub] = pages[next]
  say('mode', next === 'setup' && changing ? 'CHANGE KEY' : mode)
  say('heading', next === 'setup' && changing ? 'Use another key' : title)
  say('sub', sub)
  show('setup', next === 'setup')
  show('connect', next === 'idle')
  show('connecting', next === 'connecting')
  show('online', next === 'online')
  const up = next !== 'offline' && next !== 'closed'
  show('quit', up && next !== 'connecting')
  show('more', up)
  show('awake', up)
  if (next !== 'setup') el('key').value = ''
  if (moved && (next === 'connecting' || next === 'online')) announce(title)
  // Keep keyboard users near the new step when the button they pressed disappears.
  const focused = document.activeElement
  if (moved && focused !== document.body && !focused.getClientRects().length) el('heading').focus()
}
// The server also hands out links for this PC only. Those must never reach the buttons that
// are meant for sending, so a link is accepted only when it starts with the public address.
function links(d) {
  const sendable = (link) =>
    d?.remote.startsWith('https://') && link.startsWith(d.remote + '/') ? link : ''
  const local = d && !d.running && !d.remote
  const guest = d ? sendable(d.guest) : ''
  const test = local ? d.guest : ''
  if (guest !== guestLink) {
    guestLink = guest
    el('fallback').value = ''
    show('fallback', false)
  }
  if (test !== testLink) {
    testLink = test
    el('testFallback').value = ''
    show('testFallback', false)
  }
  const qr = d && sendable(d.host) ? d.qr : ''
  if (!qr) el('qr').removeAttribute('src')
  else if (el('qr').getAttribute('src') !== qr) el('qr').src = qr
  if (local && d.host) el('testHost').href = d.host
  else el('testHost').removeAttribute('href')
  show('scan', qr)
  show('send', guest)
  show('testHost', local && d.host)
  show('testGuest', test)
}
function render(d) {
  // A refused key can only be fixed by pasting another, so open that step. Asking once per
  // failure still lets "Keep the key I have" close it.
  if (d.key && !d.running && d.status !== last?.status && /not accept your key/.test(d.status))
    changing = true
  last = d
  if (Date.now() > noticeEnds) notice = ''
  if (d.running) changing = false
  const both = roles.every((r) => d.seats[r].online && d.seats[r].ready)
  links(d)
  if (d.remote) enter('online', both ? 'Ready to watch' : undefined)
  else enter(d.running ? 'connecting' : !d.key || changing ? 'setup' : 'idle')
  // The progress text can count seconds, so it stays out of the live status line.
  say('progress', d.running && !d.remote ? d.status || 'Connecting…' : '')
  say('status', notice || (phase === 'connecting' ? '' : d.status))
  if (phase === 'online') {
    for (const [role, renew] of [
      ['host', 'renewHost'],
      ['guest', 'renewGuest'],
    ]) {
      state(role + 'State', role, d)
      show(renew, !d.seats[role].online && d.invites[role] === 'expired')
    }
    // Only the step to do now is highlighted.
    el('guest').classList.toggle('main', d.invites.host !== 'open')
    show(
      'visit',
      roles.some((r) => d.invites[r] === 'open'),
    )
    if (both && el('both').hidden) announce(el('both').textContent)
  }
  show('both', both)
  for (const role of roles) state(role === 'host' ? 'testHostState' : 'testGuestState', role, d)
  say('quit', d.remote ? 'End movie night' : 'Close UsFlix')
  el('quit').classList.toggle('plain', !d.remote)
  show('keepKey', changing)
  show('changeKey', d.key && !d.running && !changing)
  show('test', !d.running)
  show('links', phase !== 'connecting')
  // Before the room is open these only replace the test links, so do not suggest sending them.
  say('linksTitle', d.remote ? 'New link' : 'New test link')
  say(
    'linksHint',
    d.remote
      ? 'Use this if a link was used or expired. The old link stops working.'
      : 'Only for testing on this PC. Start movie night makes the real links.',
  )
  say('resetHost', d.remote ? 'For your phone' : 'For your view')
  say('resetGuest', d.remote ? 'For your partner' : 'For partner’s view')
  show('ending', phase !== 'connecting')
  if (!typed && !el('details').contains(document.activeElement)) {
    el('title').value = d.details.title
    el('download').value = d.details.download
  }
  say(
    'gifs',
    (d.gifs.ready
      ? d.gifs.ready + (d.gifs.ready === 1 ? ' GIF' : ' GIFs') + ' ready to share.'
      : 'No GIFs yet. Add .gif files to media/gifs in the project folder.') +
      (d.gifs.skipped.length ? ' Skipped: ' + d.gifs.skipped.join(', ') + '.' : ''),
  )
}
function stopped(next, message) {
  // Old links would only lead to an error.
  links()
  enter(next)
  say('status', message)
}
// Drops any answer still on its way, so it cannot bring back links from before a click.
function pause() {
  clearTimeout(timer)
  return ++turn
}
async function refresh() {
  if (closed) return
  const mine = pause()
  let d
  try {
    const r = await fetch('/room', { signal: AbortSignal.timeout(10000) })
    if (r.ok) d = await r.json()
  } catch {}
  if (closed || mine !== turn) return
  timer = setTimeout(refresh, d?.running && !d.remote ? 1000 : 2500)
  if (d) render(d)
  else stopped('offline', 'UsFlix is not running. Double-click Start UsFlix.cmd to start it again.')
}
function question(cmd) {
  const surprises = 'Opened surprises are erased and unsent ones go back to Saved.'
  const used = roles.some((r) => last.invites[r] === 'joined')
  const info = last.details.title || last.details.download
  const cleared =
    'This clears the links, messages, voice notes and movie title. ' +
    surprises +
    ' Your place in the movie is kept.'
  if (cmd === 'quit')
    return (last.remote ? 'End movie night and close UsFlix?' : 'Close UsFlix?') + ' ' + cleared
  if (cmd === 'end') return 'End the room? Both phones disconnect. ' + cleared
  if (cmd === 'cancel') return used || info ? 'Stop connecting? ' + cleared : ''
  // Starting again or replacing a link that nobody has used loses nothing.
  if (cmd === 'connect')
    return used
      ? 'Start a new room? Anyone testing now is disconnected, and messages and voice notes are cleared. ' +
          surprises
      : ''
  return last.invites[cmd] === 'joined'
    ? 'Disconnect ' +
        (cmd === 'host' ? 'your phone' : 'your partner’s phone') +
        ' and make a new link? Messages, voice notes and opened surprises are cleared.'
    : ''
}
let busy = false
async function action(cmd) {
  if (busy || !last) return
  const ask = question(cmd)
  if (ask && !confirm(ask)) return
  busy = true
  notice = ''
  pause()
  if (cmd === 'connect') render({ ...last, running: true, remote: '', status: '' })
  try {
    const r = await fetch('/action/' + (cmd === 'cancel' ? 'end' : cmd), { method: 'POST' })
    if (cmd === 'connect' && r.status === 409) warn('Save your ngrok key first.')
    else if (!r.ok) throw Error()
    else if (cmd === 'quit') {
      closed = true
      stopped('closed', 'UsFlix is closed. You can close this tab.')
    } else if (cmd === 'host' || cmd === 'guest') {
      say('linksStatus', 'New link made for ' + (cmd === 'host' ? 'your phone.' : 'your partner.'))
      setTimeout(() => say('linksStatus', ''), 6000)
    }
  } catch {
    warn('That did not work. Try again, or check the UsFlix window.')
  }
  busy = false
  await refresh()
}
function copier(button, box, link) {
  const label = el(button).textContent
  let reset
  el(button).onclick = async () => {
    const value = link()
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      say(button, 'Copied!')
      announce('Link copied.')
      clearTimeout(reset)
      reset = setTimeout(() => say(button, label), 2000)
    } catch {
      // The link may have changed while the browser was refusing.
      if (value !== link()) return
      show(box, true)
      el(box).value = value
      el(box).select()
    }
  }
}
copier('guest', 'fallback', () => guestLink)
copier('testGuest', 'testFallback', () => testLink)
el('setup').onsubmit = async (event) => {
  event.preventDefault()
  const key = el('key').value.trim()
  // The server treats an empty key as a request to forget the saved one.
  if (!key) {
    say('keyStatus', 'Paste your ngrok key first.')
    return el('key').focus()
  }
  say('keyStatus', '')
  try {
    const r = await fetch('/key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    })
    el('key').value = ''
    if (r.ok) {
      changing = false
      notice = ''
      await refresh()
    } else {
      say(
        'keyStatus',
        r.status === 400
          ? 'That does not look like an ngrok key. Copy it again and paste it here.'
          : r.status === 409
            ? 'End the room before changing the key.'
            : 'The key was not saved. Try again.',
      )
      el('key').focus()
    }
  } catch {
    say('keyStatus', 'The key was not saved. Check that UsFlix is running.')
  }
}
el('changeKey').onclick = () => {
  changing = true
  say('keyStatus', '')
  render(last)
  el('key').focus()
}
el('keepKey').onclick = () => {
  changing = false
  render(last)
}
el('details').oninput = () => (typed = true)
el('details').onsubmit = async (event) => {
  event.preventDefault()
  const sent = { title: el('title').value, download: el('download').value }
  try {
    const r = await fetch('/details', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sent),
    })
    if (r.ok && el('title').value === sent.title && el('download').value === sent.download) typed = false
    say(
      'movieStatus',
      r.ok
        ? 'Saved for both phones.'
        : 'Not saved. Use a link that starts with https:// and has no password in it.',
    )
    if (r.ok) await refresh()
  } catch {
    say('movieStatus', 'Not saved. Check that UsFlix is running.')
  }
}
el('clear').onclick = async () => {
  if (!confirm('Clear the saved place in every movie? This cannot be undone.')) return
  try {
    const r = await fetch('/action/clear', { method: 'POST' })
    say('clearStatus', r.ok ? 'Saved positions cleared.' : 'End the room first, then clear them.')
  } catch {
    say('clearStatus', 'Not cleared. Check that UsFlix is running.')
  }
}
for (const [id, cmd] of Object.entries({
  connect: 'connect',
  cancel: 'cancel',
  quit: 'quit',
  end: 'end',
  resetHost: 'host',
  resetGuest: 'guest',
  renewHost: 'host',
  renewGuest: 'guest',
}))
  el(id).onclick = () => action(cmd)
refresh()
