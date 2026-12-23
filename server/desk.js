const el = (id) => document.getElementById(id)
let saved = null
let previous = '',
  guest = '',
  running = false
async function refresh() {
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
    el('connect').hidden = d.running
    el('mode').textContent = d.remote ? 'REMOTE ROOM' : d.running ? 'CONNECTING' : 'LOCAL PREVIEW'
    el('description').textContent = d.remote
      ? 'Use the QR code for your phone. Send the guest invitation to your partner.'
      : 'Open a temporary Cloudflare tunnel to connect both phones over different networks.'
    el('hostInfo').textContent = d.remote
      ? 'Scan with your Android camera and open in Chrome.'
      : 'Open the host view in this browser to test locally.'
    el('guestInfo').textContent = d.remote
      ? 'Send this link privately. Open it in Safari on the iPhone.'
      : 'Paste this link in a private browser window on this PC to test the second seat.'
    for (const role of ['host', 'guest']) {
      const seat = d.seats[role]
      el(role + 'State').textContent = seat.online
        ? seat.ready
          ? 'Ready'
          : 'Connected'
        : d[role]
          ? 'Available'
          : 'Link used or expired'
    }
    el('host').hidden = !!d.remote || !d.host
    el('host').href = d.host
    if (previous !== d.host) {
      previous = d.host
      el('qr').src = d.qr || 'data:,'
    }
    el('qr').hidden = !d.qr
    el('guest').hidden = !d.guest
    if (d.guest !== guest) {
      guest = d.guest
      el('fallback').hidden = true
    }
  } catch {
    el('status').textContent = 'Dashboard disconnected. Check the server window.'
  }
}
async function action(cmd) {
  if (
    cmd === 'connect' &&
    !confirm(
      'Start a temporary public Cloudflare tunnel for the invitation-only viewer app? This resets local test seats.',
    )
  )
    return
  if (
    cmd !== 'connect' &&
    !confirm(
      cmd === 'end'
        ? 'Disconnect both viewers, stop the tunnel and clear all messages and voice notes?'
        : 'Revoke this seat, clear messages and voice notes and issue a new link?',
    )
  )
    return
  try {
    const r = await fetch('/action/' + cmd, { method: 'POST' })
    if (!r.ok) throw Error()
    await refresh()
  } catch {
    el('status').textContent = 'Action failed. Check the server window.'
  }
}
el('guest').onclick = async () => {
  try {
    await navigator.clipboard.writeText(guest)
    el('guest').textContent = 'Copied!'
    setTimeout(() => (el('guest').textContent = 'Copy guest invite'), 2000)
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
el('end').onclick = () => action('end')
el('resetHost').onclick = () => action('host')
el('resetGuest').onclick = () => action('guest')
refresh()
setInterval(refresh, 2500)
