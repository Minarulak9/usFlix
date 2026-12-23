# UsFlix

A private movie room for two phones, designed for Android Chrome and iPhone Safari.

**Phase 1 · Playback prototype.** You can open a two-person room, choose matching local files, synchronize playback and exchange voice notes. The real iPhone and Android trial is still pending. The design boards also show future features such as chat, GIFs and scheduled surprises.

## Try a movie night

1. Save an identical movie file on both phones first. For the first test use a short H.264 MP4 with AAC audio. On iPhone, choose a downloaded copy in Files. You can transfer the file separately with any service you prefer.
2. On Windows, double-click **Start UsFlix.cmd**. Leave the window open. The dashboard opens at [127.0.0.1:4170](http://127.0.0.1:4170). On a fresh clone, read the setup notes below first.
3. Choose **Connect phones** and confirm. This starts a temporary Cloudflare Quick Tunnel to the viewer app. Starting it clears any local preview session. Wait for **Remote room**.
4. Scan the host QR code with the Android phone and open it in Chrome. Use **Copy guest invite** and send the link privately to the iPhone. Open it directly in Safari. The two links have different permissions.
5. On each device, tap **Join room**, **Choose local file**, then **Enable playback**. Your Android can start the three-second countdown once both phones are ready. Either person can pause, play, drag the position bar or skip ten seconds. Tap **Cinema view**, rotate to landscape and tap the video to show controls.
6. Tap the microphone to record a voice note. Stop, preview, delete or send it. Incoming notes wait for a tap. If your phone interrupts the soundtrack, pause together before recording.
7. Choose **End room** on the PC to stop the tunnel, clear the temporary clips and revoke both invitations. Close the server window after ending the room.

**Local preview.** Before connecting phones, open the host view in your normal browser and paste the guest invite into a separate private browser window on the same PC. Two tabs in the same browser profile share a session. Local links only work on the PC.

### First setup on another PC

Use Node.js 24 LTS with npm. Run the following in PowerShell from the project directory. The launcher can also install the packages and build on first run. Run the build again after pulling new code.

```powershell
npm.cmd ci
npm.cmd run build
# Optional for remote testing on Windows x64 if cloudflared is not already on PATH
.\tools\install-tunnel.ps1
npm.cmd start
```

The optional installer verifies a pinned Cloudflare release in `data/`. You can also [install cloudflared separately](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) and put it on PATH. The tunnel stays off until you start it on the dashboard. Keep the PC awake and online. The public address changes when you restart the tunnel.

### Troubleshooting and privacy

- A link is consumed only when someone joins. Unused links expire in one hour. Regenerate an individual link from the dashboard if someone opens the wrong browser or loses their session. This clears stored voice notes. Treat both links as private.
- After a reload, reselect the same local file and enable playback. Allow a few seconds for a dropped connection to recover. If the room pauses, wait for both viewers to be ready and tap play. The position lasts only for this running room.
- Match checks compare file size, duration and a digest of small samples. Movie files stay on the phones. Only metadata, playback commands and deliberately sent voice clips go through the room. The local dashboard is on a separate loopback listener. HTTPS tunnel traffic is not end-to-end encrypted between the viewers.
- The last 12 voice notes, up to 30 seconds each, live in server memory. The browser converts them to mono 16 kHz WAV. No database, persistent chat or FFmpeg install is needed for Phase 1.
- If a movie fails to play, check both image and sound in a short compatible MP4 first. The app does not convert movies or open protected offline downloads from streaming apps.

### Verification

`npm.cmd test` builds the project and tests the timeline, invitation rules and server permissions. To run the two-browser test, install desktop Chrome and point to a local test MP4 with sound lasting at least 40 seconds. Use a small test clip because this test makes a modified copy in memory to exercise the mismatch warning.

```powershell
$env:USFLIX_MOVIE = 'C:\path\to\sample.mp4'
npm.cmd run test:phones
```

The browser test uses separate Chrome contexts and simulated microphones. It does not publish a tunnel. For the real trial use separate networks, verify sound on both phones, try pausing from each, seek, record a note each way, interrupt one connection and reload one page. Check section 11 of the plan before declaring Phase 1 complete.

## Design and roadmap

Open the **[illustrated project plan](UsFlix-Plan.html)** in a browser to review the user flow, technology choices, architecture, build stages and two-phone test checklist. The plan and both images work offline.

Use [PROJECT-PLAN.md](PROJECT-PLAN.md) as the editable source of truth. The HTML file is a snapshot of version 1.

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

The proposed SQLite storage, GIF tray, chat, surprise editor and permanent resume history are outside this prototype.
