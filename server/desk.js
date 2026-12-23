const el = (id) => document.getElementById(id)
let saved = null
let closed = false,
  copyLabel = 'Copy guest invite',
  invites = {}
let previous = '',
  guest = '',
  running = false
async function refresh() {
  if (closed) return
  try {
    const r = await fetch('/room')
    if (!r.ok) throw Error()
    const d = await r.json()
    if (d.details && saved !== JSON.stringify(d.details)) {
      el('setup').hidden = false
      saved = JSON.stringify(d.details)
      el('title').value = d.details.title
      el('download').value = d.details.download
    }
    el('status').textContent = d.status
    el('gifs').textContent =
      (d.gifs.ready
        ? d.gifs.ready + (d.gifs.ready === 1 ? ' GIF' : ' GIFs') + ' ready to share.'
        : 'No GIFs yet. Add .gif files to media/gifs in the project folder.') +
      (d.gifs.skipped.length ? ' Skipped: ' + d.gifs.skipped.join(', ') + '.' : '')
    running = d.running
    invites = d.invites
    el('connect').hidden = d.running
    el('mode').textContent = d.remote ? 'REMOTE ROOM' : d.running ? 'CONNECTING' : 'LOCAL PREVIEW'
    el('description').textContent = d.remote
      ? 'Use the QR code for your phone. Send the guest invitation to your partner.'
      : 'Open a temporary Cloudflare tunnel to connect both phones over different networks.'
    // A link that works only on this PC must not be mistaken for the real invitation.
    const waiting = d.running && !d.remote
    copyLabel = d.remote ? 'Copy guest invite' : 'Copy test link · This PC only'
    if (el('guest').textContent !== 'Copied!') el('guest').textContent = copyLabel
    el('hostInfo').textContent = waiting
      ? 'Your QR code appears here when the address works.'
      : d.remote
        ? 'Scan with your Android camera and open in Chrome.'
        : 'Open the host view in this browser to test locally.'
    el('guestInfo').textContent = waiting
      ? 'The link to send appears here when the address works.'
      : d.remote
        ? 'Send this link privately. Open it in Safari on the iPhone.'
        : 'Paste this link in a private browser window on this PC to test the second seat.'
    for (const role of ['host', 'guest']) {
      const seat = d.seats[role]
      el(role + 'State').textContent = seat.online
        ? seat.ready
          ? 'Ready'
          : 'Connected'
        : waiting
          ? 'Waiting for address'
          : { open: 'Link ready', joined: 'Joined, offline now', expired: 'Link expired' }[invites[role]]
    }
    el('host').hidden = d.running || !d.host
    el('host').href = d.host
    if (previous !== d.host) {
      previous = d.host
      el('qr').src = d.qr || 'data:,'
    }
    el('qr').hidden = !d.qr
    el('guest').hidden = waiting || !d.guest
    if (d.guest !== guest) {
      guest = d.guest
      el('fallback').hidden = true
    }
  } catch {
    offline('UsFlix is not running. Start it again to continue.')
  }
}
function offline(message) {
  el('status').textContent = message
  // Old links would only lead to an error.
  for (const id of ['host', 'guest', 'qr', 'connect']) el(id).hidden = true
  for (const role of ['host', 'guest']) el(role + 'State').textContent = ''
}
async function action(cmd) {
  const cleared = 'Delivered surprises are erased and unsent ones go back to Saved.'
  const questions = {
    connect:
      'Open a temporary public Cloudflare address for your two invitations? This restarts the room. ' +
      cleared,
    end: 'End movie night? Both phones disconnect, and messages and voice notes are cleared. ' + cleared,
    quit: 'End movie night and close UsFlix? Messages and voice notes are cleared. ' + cleared,
  }
  // Replacing a link nobody has used changes nothing else.
  const question =
    questions[cmd] ??
    (invites[cmd] === 'joined'
      ? 'Disconnect this phone and make a new link? Messages, voice notes and opened surprises are cleared.'
      : '')
  if (question && !confirm(question)) return
  try {
    const r = await fetch('/action/' + cmd, { method: 'POST' })
    if (!r.ok) throw Error()
    if (cmd === 'quit') {
      closed = true
      offline('UsFlix is closed. You can close this tab.')
    } else await refresh()
  } catch {
    el('status').textContent = 'Action failed. Check the server window.'
  }
}
el('guest').onclick = async () => {
  try {
    await navigator.clipboard.writeText(guest)
    el('guest').textContent = 'Copied!'
    setTimeout(() => (el('guest').textContent = copyLabel), 2000)
  } catch {
    el('fallback').hidden = false
    el('fallback').value = guest
    el('fallback').select()
  }
}
el('details').onsubmit = async (event) => {
  event.preventDefault()
  try {
    const result = await fetch('/details', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: el('title').value, download: el('download').value }),
    })
    el('movieStatus').textContent = result.ok
      ? 'Saved for both viewers.'
      : 'Check the title and use an HTTPS link without embedded credentials.'
  } catch {
    el('movieStatus').textContent = 'Could not reach the dashboard.'
  }
}
el('clear').onclick = async () => {
  if (!confirm('Permanently remove all saved playback positions?')) return
  try {
    const r = await fetch('/action/clear', { method: 'POST' })
    el('movieStatus').textContent = r.ok ? 'Saved positions cleared.' : 'End the active room first.'
  } catch {
    el('movieStatus').textContent = 'Could not reach the dashboard.'
  }
}
el('connect').onclick = () => action('connect')
el('quit').onclick = () => action('quit')
el('end').onclick = () => action('end')
el('resetHost').onclick = () => action('host')
el('resetGuest').onclick = () => action('guest')
refresh()
setInterval(refresh, 2500)
