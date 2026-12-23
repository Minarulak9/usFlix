# UsFlix

**Project plan · Version 1 · Design approved · Software built, real-phone trial pending**

Two people watch the same downloaded movie on separate networks. One uses Android Chrome, the other iPhone Safari. Each phone plays the full-quality file from its own storage. The Windows PC keeps the players together and delivers messages, reactions and surprises.

**The first thing to prove** is that both real phones can play, pause, seek and recover together with sound. A smooth movie takes priority over every extra feature.

## 01 · Decisions and scope

| Area | Decision |
| --- | --- |
| People | One private room for two viewers. Both control playback. The Android host prepares surprises for the iPhone guest. |
| Experience | A mobile website opened from a link. No app-store install or viewer account. Use landscape for the film and portrait for setup and chat. |
| Movie | Use the same locally saved file on both phones. Transfer separately in advance. The room may show an optional download link. |
| Picture and sound | Preserve the original whenever both phones support it. Target 1080p SDR with H.264 video and stereo AAC audio in MP4 for compatibility. |
| Interaction | Text chat, short voice notes, emoji reactions, a preloaded personal GIF collection, instant gifts and timed surprises. |
| Hosting | Run the app on the existing Windows PC with an i5 U-series processor and 16 GB RAM. Keep it awake and online during the date. |
| Connection | Start with a temporary Cloudflare Quick Tunnel for testing. Use a separate invitation for each role. Aim for zero additional monthly cost. |
| Exclusions | No subtitles, live calls, screen sharing, movie streaming, mandatory cloud library, native phone apps or subscriptions in the first release. |

The visuals and priorities are agreed. The stack, timing thresholds, retention limits and hosting choices below are proposed implementation defaults. Neither phone has been tested yet. Local playback removes the need for a continuous movie stream. Device performance, audio interruptions and network delays can still affect the experience.

## 02 · Approved visuals

### Landscape cinema

![UsFlix landscape player with playback controls, sync status, reactions and chat](design/UsFlix-Player.png)

Keep the center clear. Place the two avatars and sync status at the top, with the timeline, ten-second skips, pause and social controls along the bottom. Single-tap shows controls. Double-tap sends a heart. Hide controls after a few seconds of inactivity and keep them visible while someone is using them.

### Waiting room, chat and surprises

![Three portrait concepts showing the waiting room, voice and GIF chat, and private surprise editor](design/UsFlix-Mobile.png)

The mockups set the direction for color, hierarchy and spacing. The sample title, artwork, avatars, cat GIFs and messages are illustrative. The PNGs are design references. They do not contain working controls or separate animated assets.

- **Waiting room.** Show the movie, both viewers and their readiness. Show **Get movie** only when a transfer link is provided. Always offer **Choose local file**. Display **Start together** when both are ready.
- **Chat.** Keep the current video element alive when opening chat or rotating the screen. Offer a compact preview, text composer, voice recorder, emoji and GIF tabs. Brief incoming messages fade away. A quiet mode hides overlays without losing messages.
- **Surprises.** Show the editor only to the host. Provide preview, send now, schedule, edit and cancel. The guest sees the reveal, never the preparation screen.
- **Visual language.** Midnight background, off-white text, warm rose accent (#FF819E), mint for successful checks and dark translucent controls. Pair status colors with words. Use a system sans-serif, a serif movie title and consistent line icons.
- **Phone ergonomics.** Allow at least 44 CSS pixels for touch targets. Respect notches, home indicators, large text and reduced motion. Collapse secondary actions into a drawer on small screens. A touch lock must retain a visible unlock action.

The [original image prompts](design/UsFlix-prompts.txt) are saved with the full-resolution PNGs.

## 03 · Movie-night flow

### Before the date

1. **Prepare one file.** The host tests the movie on both platforms or uses the optional preparation tool in section 06. Keep the original. Transfer the exact same prepared copy to both phones.
2. **Share the file separately.** Use an existing transfer service for files you can share. [TransferNow](https://www.transfernow.net/en/send-large-files/without-registration) offers links up to 5 GB for seven days on its free tier. For a larger movie, use a suitable existing drive or transfer service. A link is optional if both already have the file.
3. **Prepare the room.** On the PC, pick a display title, add an optional HTTPS transfer link, choose favorite GIFs and prepare gifts. Store personal assets outside the public web folder.
4. **Start the session.** The planned Windows launcher starts the server, checks it locally and opens the tunnel. Show the host a local dashboard with a host QR code, **Copy guest invite**, connection status and **Stop room**. Only the guest invitation goes to the partner.

### On the phones

1. The host scans the host QR code on Android. The guest opens her invitation in Safari. If a messaging app opens its own browser, choose **Open in Safari** or **Open in Chrome**.
2. If needed, **Get movie** opens the external provider. Save the actual MP4, then return to UsFlix. On iPhone, choose **Files → On My iPhone** or ensure the file is fully downloaded. On Android, use Downloads. A cloud placeholder or a streaming app's offline download will not work as a local file.
3. Each viewer taps **Choose local file**. The app reads metadata and checks playback locally. The other viewer sees **Choosing file**, **Checking**, **Ready** or **Needs attention**. The room cannot reliably display progress for a download happening on another website.
4. Each person taps **I'm ready** to enable audio and confirm a short playback check. Show a clear retry button when the browser blocks playback. Only start after both checks pass.
5. The host taps **Start together**. Both screens count down from three against the same clock. Either person can pause, take a break, skip or seek. A change affects both phones. Volume, overlays and touch lock remain local.
6. At the end, reveal an optional final letter. **End room** revokes invitations, stops the tunnel and clears session content. The downloaded films remain on the phones until their owners delete them.

### Returning another day

Offer **Continue together** from the saved position when both phones select the matching movie again. Start a fresh room with new invitations. Re-selecting a file after a page reload is expected. If the transfer link expired, viewers who have local copies can continue.

## 04 · Architecture and data flow

Three separate paths keep a large download from competing with the room during playback.

```text
BEFORE THE DATE
Windows PC → external transfer service → iPhone local file
           → local copy or same link   → Android local file

DURING THE DATE
Android Chrome                         iPhone Safari
local file → player                    local file → player
       ↕ HTTPS / WebSocket                    ↕
       └───────── Cloudflare tunnel ──────────┘
                         ↕
             Windows PC · one Node process
               ├─ Express · UI and media
               ├─ Socket.IO · room state
               ├─ SQLite · preferences and resume
               └─ private GIFs, gifts and voice notes
```

| Path | What travels | Design rule |
| --- | --- | --- |
| Movie transfer | One original or prepared file per phone through the chosen provider | Complete before watching. UsFlix only holds an optional link. No movie upload endpoint. |
| Room control | Small commands, clock samples, readiness, positions, text and media IDs | One shared connection per phone. The server resolves conflicting actions and returns the current state. |
| Interaction media | Authorized GIFs, photo reveals and voice clips over HTTPS | Load small assets separately. Use an ID in the chat event instead of inserting binary files into playback messages. |

The PC is the only application server. The tunnel provides a public HTTPS route to the viewer app. The PC administration screen stays local on a separate loopback-only listener outside the tunnel. The host's phone gets only the controls required for the date.

**Failure boundary.** If the external file provider goes offline after both downloads finish, the movie is still available. If the PC, tunnel or a phone loses its connection, coordinated playback and messages are affected. Pause after a short grace period to avoid drifting into different scenes.

## 05 · Technology choices

| Layer | Proposed technology | Purpose |
| --- | --- | --- |
| Mobile app | React, TypeScript, Vite | Build a small responsive interface with one persistent player. Serve the production build from Express. |
| Styling | Tailwind CSS, native CSS transitions, Phosphor icons | Recreate the approved design. Use opacity and transforms for short effects. |
| Playback | HTML video with `playsinline`, File API and object URLs | Let the browser read a selected local file without copying the entire movie into JavaScript memory. Release old object URLs on replacement. |
| Server | Node.js LTS, Express, TypeScript | One process for the room, access checks, static app files and controlled media delivery. |
| Real time | Socket.IO over WebSocket with its standard fallback | Exchange controls and messages, reconnect and request fresh room state. |
| Storage | SQLite plus private folders on the PC | Store small records and asset references. Keep media bytes in files. No separate database service. |
| Voice | Microphone permission, MediaRecorder, HTML audio | Record on demand, preview locally, then send. Select a supported format at runtime. |
| Media tools | FFprobe and FFmpeg, only when required | Inspect or prepare movie files offline and convert incompatible voice notes if testing requires it. |
| Remote access | Cloudflared Quick Tunnel over HTTPS | Test from separate networks without router changes. Keep the connection method replaceable. |
| Startup | Windows launcher and local dashboard | Start, show invite links, check health and stop only this project's processes. |

**Keep the first build small.** Use one project, one room and one server. Skip Docker, Redis, live transcoding, WebRTC, adaptive streaming, custom transfer infrastructure and a service worker. Add home-screen installation only if a stable address is adopted and it helps both viewers.

**Connection trade-off.** [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) are for testing. The public address changes on restart, uptime is not guaranteed and the service limits simultaneous requests. No speed or unlimited-transfer assumption is needed. If a reusable address becomes important, evaluate a named tunnel with a domain or [ngrok's assigned domain and usage limits](https://ngrok.com/docs/pricing-limits/free-plan-limits). Keep the film outside either tunnel.

## 06 · Movie preparation and readiness

| Input | Recommended action |
| --- | --- |
| Both browsers play the file with sound | Keep it unchanged. |
| Video and audio are compatible but the container is unsuitable | Repackage into MP4 without re-encoding when possible. |
| Only the sound is incompatible | Copy the video and convert the audio to stereo AAC. |
| Video cannot play smoothly or has incompatible HDR or codec support | Prepare one compatible SDR H.264 MP4 copy before the date. Test a short sample first. Conversion can take time and reduce quality. |

Keep movies outside the repository. Inspect the source only when needed. Never overwrite it. If preparation is needed, run it once on the PC and give both phones the same output. A file extension alone is not a compatibility test.

**Ready means** the room is connected, a local file is readable, metadata is available, the player can start and seek, and the viewer has confirmed sound. Compare file size and duration to catch common mismatches. If necessary compare a few small sampled byte ranges locally and exchange only their digest. These checks detect likely mistakes without proving full file identity. On mismatch, stop the countdown and offer **Choose another file**.

**Phone behavior.** Keep the video inline so custom chat and gift overlays remain visible. Use a full-window landscape layout if system fullscreen hides controls. Ask for a tap to resume whenever Safari or Chrome requires it. Request screen wake lock only where available and release it when playback ends. GIF or microphone failures must never block readiness.

## 07 · Synchronization and recovery

### One shared timeline

1. The PC owns the room's current movie ID, play state, media position, reference time and increasing revision number. Each phone samples round-trip times to estimate the server clock. Prefer low-latency samples and refresh after reconnecting.
2. A phone sends a command with a unique ID and the last revision it saw. The server checks permissions, validates the requested position and processes commands in order. Ignore duplicate commands and reject outdated actions with a fresh snapshot.
3. Broadcast the resulting state to both phones. Schedule the initial start at a shared future time for the countdown. For a playing movie, the target is the reference position plus elapsed server time. A paused movie keeps a fixed position.
4. Compare local time to the target periodically, after seeking and when returning to the foreground. Use the video element's own clock for the timeline display. Avoid updates to the entire interface on every frame.

### Initial tuning values

| Observed difference | Response to test |
| --- | --- |
| Less than 100 ms | Leave playback alone. |
| 100–500 ms sustained | Temporarily adjust speed within 0.97×–1.03× if smooth on both devices. Restore 1× as soon as aligned. |
| More than 500 ms | Seek once to the current shared target. Wait for that seek to finish before another correction. |
| Repeated stalls or blocked audio | Pause both, identify the affected phone and show a local retry action. |

The proposed goal is a playback gap below 200 ms for at least 95% of steady-state samples during a stable 20-minute test. Exclude intentional pauses, active seeks and reconnection periods. Compare visible timecodes on both phones as well as estimated player timestamps. This is an acceptance target, not a guarantee.

### Failure handling

| Situation | Expected behavior |
| --- | --- |
| A phone goes offline | Show **Reconnecting**. Allow a short grace period, initially three seconds after detection, then pause locally and on the connected side. |
| Connection returns | Fetch the authoritative state, refresh clock estimates, discard stale commands and resume only after both are ready. |
| Call, lock screen or background suspension | Handle visibility and media interruption events when available. A missing heartbeat is the fallback. Recheck audio and time on return. |
| Refresh or lost file access | Preserve room position, request local file selection again and validate before resuming. |
| PC or tunnel restarts | Stop the old session. Create fresh links and offer the last saved position for the same file. |
| Both viewers act at once | Apply the first valid command for the current revision. Both screens converge on the same server response. |

## 08 · Chat, voice notes and GIFs

**Text and emoji.** Send short plain-text messages with sender, time and message ID. Show pending, sent or retry states. Deduplicate after reconnection. Keep only a short recent history for the current room. Reactions float briefly near the edge of the picture. Limit concurrent animations and respect quiet mode.

**Voice notes.** Tap the microphone to request permission over HTTPS. Record for up to 30 seconds, then preview, delete or send. Stop microphone capture immediately after recording or cancellation. Never autoplay incoming notes. Prefer formats both phones can play. Convert short clips on the server only if cross-platform playback fails. Test recording and listening while the movie plays. If the browser interrupts movie audio, offer a shared pause and resume instead of promising automatic volume control.

**Custom GIFs.** The host adds files to `media/gifs/` before the date. Validate file type, dimensions and size. Give approved assets stable IDs and small thumbnails. Preload a few favorites on both phones after the room loads, then fetch the rest as the drawer opens. Send IDs for reactions. Remove finished animations and cap active overlays. Use animated WebP or muted inline MP4 only for noticeably heavy GIFs after testing. Keep the originals.

**Graceful fallback.** A rejected microphone permission leaves text, GIFs and playback usable. A missing reaction shows a placeholder in chat. If a message fails, let the sender retry without repeating playback commands.

## 09 · Secret surprises

The host selects an effect, enters an optional message or chooses a photo, previews the result privately and chooses **Send now** or **Schedule**. The guest should receive the content only when it is revealed. Keep the schedule and unreleased assets on the server.

| Example movie time | Reveal | Behavior |
| --- | --- | --- |
| 00:15:00 | Heart shower | A short, dismissible burst near the edges. |
| 00:32:45 | Love letter | A small envelope opens on tap. A longer note waits in chat. |
| 01:10:20 | Shared photo | Show a compact framed memory without blocking the scene. |
| End credits | Mystery gift | Let the guest tap to reveal the final message. |

These times and messages are examples. The first release needs hearts, a letter and a photo. Rose petals, stars, kisses and extra gift themes can follow if wanted.

- Trigger from the shared movie position, never the wall clock. Pauses freeze the schedule.
- Mark an event delivered once. Rewinding should not repeat it. Skip events crossed by a forward seek and let the host resend manually.
- If the guest disconnects, hold the event until both return. Avoid a burst of missed gifts. Acknowledge receipt and deduplicate by event ID.
- A reduced-motion viewer receives a still version. A quiet-mode viewer gets a discreet pending gift indicator. The host can cancel an unreleased surprise.

## 10 · Privacy, storage and operations

### Room access

- The tunnel URL is public. Require separate random, expiring invitations for host and guest. Exchange each invitation after an explicit join action for a role-bound session. Prevent link preview bots from consuming an invite. Remove the token from the address bar after joining.
- Limit the room to two active viewer roles. Allow a reconnect using the existing session. Let the PC owner revoke and reissue a guest invite. Validate every privileged operation and media request on the server.
- Keep credentials, invite tokens, chat and private file names out of logs. Use HTTPS, same-origin requests, secure session cookies and input and upload limits. Render messages as text. Only allow HTTPS download links and do not fetch them through the server.
- The PC handles room content and the tunnel provider carries traffic. HTTPS does not make the room end-to-end encrypted. The external file provider has its own retention and sharing rules.

### Proposed storage defaults

| Data | Location and lifetime |
| --- | --- |
| Movies | Each phone and the chosen transfer provider. Keep out of the app database, public folder and source control. |
| Room state and invitations | In server memory for the current session. Invalidate on end or restart. |
| Resume position and preferences | SQLite in `data/`. Keep until cleared. Save periodically and on pause or exit. |
| Chat and voice | Temporary messages in memory and clips in a private session folder. Clear on **End room** and clean up abandoned sessions on the next startup. |
| GIFs and personal photos | Host-controlled originals in `media/gifs/` and `media/surprises/`. Retain until the host deletes them. Avoid persistent guest caching of private reveals. |
| Surprise schedule | Private host drafts in SQLite until sent or deleted. Expire the active schedule at room end. Reuse only when the host explicitly selects a draft. |

Retention and host-only surprise controls are reversible starting choices. Ending a room cannot erase files saved independently on either phone or at a transfer provider.

### Project layout

| Path | Responsibility |
| --- | --- |
| `client/` | Phone interface, local player, chat, reaction tray and host controls |
| `server/` | Room coordination, access checks, storage and local dashboard |
| `design/` | Two approved PNGs and original prompts |
| `media/gifs/` | Personal reaction collection, excluded from Git |
| `media/surprises/` | Private gift assets, excluded from Git |
| `data/` | SQLite, temporary voice files and local runtime data, excluded from Git |

## 11 · Build order and acceptance tests

| Stage | Build | Finish when |
| --- | --- | --- |
| 1 · Prove playback | Minimal two-person room, invitations, tunnel, local file picker, shared clock, controls, one voice-note exchange | The real Android and iPhone can play with sound, pause, seek, exchange a voice clip and recover across different networks. |
| 2 · Shape the experience | Waiting room, readiness, countdown, landscape controls, connection indicator and resume | The approved screens work at phone sizes and survive rotation, refresh and interrupted playback. |
| 3 · Add conversation | Text, voice preview, emoji, preloaded GIFs, quiet mode and reduced motion | Both people can react without sustained stutter or accidental seeks. Denying microphone access is safe. |
| 4 · Add surprises | Private editor, preview, immediate and scheduled hearts, letters and photos | A guest cannot inspect pending surprises. Trigger, pause, skip, rewind and reconnect behave as specified. |
| 5 · Make it repeatable | Windows launcher, local dashboard, invite renewal, cleanup and error messages | A full movie night runs from one launch through clean shutdown. A second date starts without stale messages or invites. |

### Real-device test checklist

Desktop results are in [HANDOFF.md](HANDOFF.md). These boxes stay open until both real phones pass.

- [ ] Record the actual iPhone, Android, browser versions and test file properties. Use separate networks, then repeat with a weaker connection.
- [ ] Try a local 1080p MP4, a mismatched file, a missing file and a video with unsupported audio. Confirm neither phone uploads the film to UsFlix.
- [ ] Run the 20-minute synchronization test and a full-length viewing session. Measure time drift, stalls, delayed controls, audio continuity, heating and battery use.
- [ ] Test rapid alternating pause, seek and skip commands. Verify clock recovery after temporary disconnection, a call, screen lock, refresh and server restart.
- [ ] Test portrait, landscape, keyboard open, notches, large text, touch lock and reduced motion. Keep key actions reachable.
- [ ] Send voice notes both ways. Try denied microphone permission, cancellation, failed uploads, repeated GIFs and simultaneous chat.
- [ ] Test guest access to the host editor and unreleased files, a third viewer, expired invites, link previews, closing the room and cleanup after a crash.
- [ ] Verify each timed surprise fires once, respects pauses and can be dismissed. Confirm a guest can finish the movie with overlays hidden.

**Release decision.** Start with stage 1. If a phone cannot consistently play the same movie with sound and recover after interruptions, fix that before polishing effects. Decide on a stable tunnel address only after the two-phone trial. No paid hosting, domain purchase or public deployment is required to review this plan.

## 12 · Implementation references

- [Apple's Safari download locations](https://support.apple.com/guide/iphone/customize-your-safari-settings-iphb3100d149/ios) and [finding downloads in Files](https://support.apple.com/en-us/102440) guide the guest flow.
- [WebKit's iOS playback policies](https://webkit.org/blog/6784/new-video-policies-for-ios/) and [MDN's File API guide](https://developer.mozilla.org/en-US/docs/Web/API/File_API/Using_files_from_web_applications) cover inline playback and selected local files.
- [Microphone access requirements](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) and [recording format detection](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/isTypeSupported_static) inform voice-note testing.
- [Socket.IO recovery](https://socket.io/docs/v4/connection-state-recovery/) and [delivery guarantees](https://socket.io/docs/v4/delivery-guarantees/) explain why a reconnect needs an explicit state check.
- [FFmpeg stream copy](https://ffmpeg.org/ffmpeg.html#Streamcopy) describes how compatible tracks can be preserved.
- [Cloudflare WebSockets](https://developers.cloudflare.com/network/websockets/) and [Quick Tunnel limitations](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) cover the proposed test connection.
