# UsFlix

A private movie room for two phones, designed for Android Chrome and iPhone Safari.

**Just want to watch?** [Read the easy guide](GUIDE.md).

**Returning to development?** [Read the handoff](HANDOFF.md).

**Phase 5 · Repeatable movie nights.** The waiting room checks both copies, plays a local preview and waits for each viewer to confirm sound. The two phones share the movie clock, playback controls, breaks and a saved position. Text chat, voice notes, floating reactions, personal GIFs and a quiet mode work alongside the movie. The host can prepare secret hearts, letters and photos and time them to the film. Testing on a real iPhone is still pending.

## Try a movie night

1. Save an identical movie file on both phones first. For the first test use a short H.264 MP4 with AAC audio. On iPhone, choose a downloaded copy in Files. You can transfer the file separately with any service you prefer.
2. On Windows, double-click **Start UsFlix.cmd**. Leave the window open. The dashboard opens at [127.0.0.1:4170](http://127.0.0.1:4170). The launcher installs and prepares updates by itself when needed. Starting it twice only opens the dashboard again.
3. Open **Tonight’s movie** to optionally set a shared title and an external HTTPS download link. **Save details** makes these available to both viewers. Choose **Connect phones** and confirm. Starting the temporary Cloudflare Quick Tunnel clears local preview seats and notes but keeps these details. Wait for **Remote room**. UsFlix first tests the new address from the public internet. Cloudflare sometimes needs several minutes to publish it, so leave the dashboard open. The QR code appears only once the address works.
4. Scan the host QR code with the Android phone and open it in Chrome. Use **Copy guest invite** and send the link privately to the iPhone. Open it directly in Safari. The two links have different permissions.
5. On each phone tap **Join room**. If necessary, use **Get movie** to download from the external provider and return to the room. Tap **Choose local file**, then **Check picture & sound**. Watch the five-second local preview. Tap **I’m ready** only after confirming picture and sound. Once both are ready, the host can start the three-second countdown.
6. Tap the microphone to record a voice note. Stop, preview, delete or send it. Incoming notes wait for a tap. If your phone interrupts the soundtrack, pause together before recording.
7. Choose **End room** on the PC to save progress, stop the tunnel, clear the title, transfer link, messages and temporary clips, and revoke invitations. Choose **Close UsFlix** to do the same and stop the server. Closing the server window also saves your place and stops the tunnel.

### Watching together

- Rotate a phone to landscape during the film or choose **Cinema view**. The same player stays mounted through rotation. This is an in-page player, so browser bars may remain visible. Tap the movie to show or hide controls. Supported browsers request a screen wake lock while playing.
- Play, pause, ten-second skips, dragging the timeline and **Break** affect both phones. **Mute** and **Lock controls** apply only to your phone. Tap **Unlock** to restore controls. The connection indicator measures a round trip to the room server, not the difference between video frames.
- After a connection loss or interruption, wait for both phones to reconnect, then press play if the room paused. Reloading a browser requires reselecting the movie and confirming playback again.
- For a new session select matching copies, confirm both previews and choose **Continue together** or **Start from beginning** on the host phone. Completed movies and the first second of a film have no saved position.

**Local preview.** Before connecting phones, open the host view in your normal browser and paste the guest invite into a separate private browser window on the same PC. Two tabs in the same browser profile share a session. Local links only work on the PC.

### Talking during the movie

- **Chat.** Tap the speech bubble on the player or in the waiting room. The movie keeps playing above the messages, or beside them in landscape. A message written without a connection is sent when the phone reconnects. Tap **Retry** if one could not be sent.
- **Reactions.** Double-tap the picture to send a heart. More emoji are under the smiley in landscape and below the title in portrait. Reactions are not saved, and nothing is sent while you are disconnected.
- **GIFs.** Before the date, copy `.gif` files into `media/gifs/` on the PC. Each can be up to 5 MB and 1024 pixels per side, with 60 in total. The first six by file name load in advance, so start your favorites with `01`, `02` and so on. The tray shows six at a time to keep the connection free for the movie controls. **Tonight’s movie** on the dashboard shows how many are ready and why any were skipped. File names stay on the PC.
- **Quiet mode.** Tap the bell in chat to hide message previews, emoji and GIFs over the movie on your phone only. Messages still wait in chat. With the phone’s reduced motion setting, reactions and GIFs appear as still pictures.

### Surprises, for the host only

1. After connecting the phones, tap **Surprises** in the waiting room, or the gift on the landscape player. Your partner has no such button and gets no sign that anything is planned.
2. Choose hearts, a letter or a photo. **Preview** shows exactly what your partner will see and sends nothing.
3. Send it right away, pick a movie time, or save it for later. **At the end** suits a final letter.

- Times follow the movie, so pausing also pauses the schedule. Each surprise appears once, even after rewinding. Jumping forward past one marks it **Skipped**, and you can open it and send it yourself.
- If your partner is offline, the surprise waits for them. Several at once arrive one after another. Tap a waiting surprise to cancel it.
- Add photos before the movie. Opening the photo picker hides the page on some phones, which pauses the film for both of you.
- In quiet mode your partner sees only a small gift button. Opened or dismissed surprises stay in chat until the room ends.
- **End room**, **Connect phones** and restarting the server return unsent surprises to **Saved** with their times, and erase delivered ones. Schedule them again for the next movie night.

### First setup on another PC

Use Node.js 24 LTS with npm. Run the following in PowerShell from the project directory. **Start UsFlix.cmd** does the install and build steps for you, on first run and after pulling new code.

```powershell
npm.cmd ci
npm.cmd run build
# Optional for remote testing on Windows x64 if cloudflared is not already on PATH
.\tools\install-tunnel.ps1
npm.cmd start
```

The optional installer verifies a pinned Cloudflare release in `data/`. You can also [install cloudflared separately](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) and put it on PATH. The tunnel stays off until you start it on the dashboard. Keep the PC awake and online. The public address changes when you restart the tunnel.

### Troubleshooting and privacy

- A link is consumed only when someone joins. Unused links expire in one hour. Tapping a used link again works only on the phone that joined with it. Make a new link from the dashboard if someone opens the wrong browser or loses their session. Replacing a link that a phone has joined with clears messages and voice notes. Replacing an unused one clears nothing. Treat both links as private.
- Progress is stored locally in `data/playback.sqlite` by sampled file fingerprint and byte count. The server writes the position every five seconds while playing and when pausing or ending the room. Use **Tonight’s movie → Clear history** on the PC after ending the room to remove all saved positions.
- **Joined, offline now** on the dashboard means the phone still has its seat and can return by itself. It does not need a new link.
- If the PC restarts or the tunnel stops, the address changes. Your position and unsent surprises are saved. Connect phones again and share the new links. Phones say when their room has ended.
- **Another program is using port 4170** means UsFlix cannot start until that program closes. **Cloudflared is not installed** means running `tools\install-tunnel.ps1` once.
- **No sound is playing** or **No picture is showing** during the check means this phone cannot decode part of the file. Films with AC-3 or DTS sound often do this. Use a copy with H.264 video and AAC sound on both phones.
- Match checks compare file size, duration and a digest of small samples. Movie files stay on the phones. Only metadata, playback commands and the messages, reactions, GIFs and voice clips you share go through the room. The local dashboard is on a separate loopback listener. HTTPS tunnel traffic is not end-to-end encrypted between the viewers.
- The last 100 messages and 12 voice notes, up to 30 seconds each, live in server memory only. The browser converts them to mono 16 kHz WAV. SQLite is included with Node.js. No separate database server or FFmpeg installation is required.
- Surprises and their photos are stored on this PC, in `data/playback.sqlite` and `media/surprises/`, until you delete them, or until the room ends after delivery. Photos are resized on your phone, which also removes their location data. Your originals are not changed. **Clear history** removes positions only.
- If a movie fails to play, check both image and sound in a short compatible MP4 first. The app does not convert movies or open protected offline downloads from streaming apps.

### Verification

`npm.cmd test` builds the project and tests the timeline, invitation rules, server permissions, chat delivery, GIF checks, and the timing and secrecy of surprises. It also rehearses two complete dates with a restart between them, using a stand-in for Cloudflare so nothing becomes public. To run the two-browser tests, install desktop Chrome and point to a local test MP4 with sound lasting at least 40 seconds. Use a small test clip because this test makes a modified copy in memory to exercise the mismatch warning.

```powershell
$env:USFLIX_MOVIE = 'C:\path\to\sample.mp4'
npm.cmd run test:phones
```

The browser tests cover playback, conversation and surprises at the same time on separate local servers. They use separate Chrome contexts, in-memory progress databases and simulated microphones. It does not publish a tunnel. For an additional compatibility check, install the Playwright WebKit browser and set `$env:USFLIX_WEBKIT = '1'` before running the browser test. This replaces the guest browser and omits microphone testing. On Windows WebKit, a plain video element also rejected local MP4 object URLs on our test machine. In that case the optional check verifies the error path and reports the playback test as skipped. This does not establish whether iOS Safari works.

For the real trial use separate networks. Verify sound, pause and seek from each phone, rotate during playback, record a note each way, interrupt one connection and reload one page. End the room, start another with the same movie, and verify the shared resume point. See section 11 of the plan.

## Design and roadmap

Open the **[illustrated project plan](UsFlix-Plan.html)** in a browser to review the user flow, technology choices, architecture, build stages and two-phone test checklist. The plan and both images work offline.

Use [PROJECT-PLAN.md](PROJECT-PLAN.md) as the editable source of truth. The HTML file is a snapshot of version 1.

### Phase 2 browser captures

The [ready screen](design/phase-2/ready.png), [landscape controls](design/phase-2/cinema.png) and [resume prompt](design/phase-2/resume.png) show the working app with a generated test clip.

### Phase 3 browser captures

[Chat](design/phase-3/chat.png), [GIF tray](design/phase-3/tray.png), [landscape chat](design/phase-3/chat-landscape.png) and [reactions](design/phase-3/reactions.png), shown with generated test media.

### Phase 4 browser captures

[Host list](design/phase-4/surprises.png), [editor](design/phase-4/editor.png), [hearts](design/phase-4/hearts.png), [photo](design/phase-4/photo.png) and [letter](design/phase-4/letter.png), shown with generated test media.

### Original design files

- [Landscape player](design/UsFlix-Player.png) · 1774 × 887
- [Waiting room, chat and surprise controls](design/UsFlix-Mobile.png) · 1536 × 1024
- [Original generation prompts](design/UsFlix-prompts.txt)

## Project folders

| Folder | Purpose |
| --- | --- |
| `client/` | Mobile player, waiting room and chat |
| `server/` | Playback sync, room access and messages |
| `design/` | [Landscape player](design/UsFlix-Player.png), [mobile screens](design/UsFlix-Mobile.png) and generation prompts |
| `media/gifs/` | Your custom reaction GIFs |
| `media/surprises/` | Personal photos and surprise assets |
| `data/` | Local database and runtime files |

## Playback plan

Each phone plays a local copy of the same movie. Transfer the file separately before watching. The room can offer an optional download link. Keep movie files outside the project.

A real movie night on both phones comes next. Decide on a stable address after that.
