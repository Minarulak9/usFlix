# UsFlix 2.0 implementation plan

**Phases 2 to 8 are built and tested on one PC · Real phones, a real ngrok room and the Windows app window are still open · [Phase 1 results](lab/RESULTS.md)**

A Windows host picks one video, shares a private room link and a four-digit PIN, and starts a synchronized movie night with friends on PCs and phones. People who already have the file can use it immediately after checking it. If the host allows downloads, other viewers can start once enough of the movie is playable. Joining the movie never joins a call.

## How to use this plan

- [Product decisions and the complete user journey](#product-decisions)
- [Creator credit and personal-use rights](#creator-credit-and-personal-use-rights)
- [System design and privacy boundaries](#system-design)
- [Build order and dependencies](#build-order)
- [Phase 1 — Prove the difficult parts](#phase-1)
- [Phase 2 — Group rooms and access](#phase-2)
- [Phase 3 — Desktop dashboard and hosting](#phase-3)
- [Phase 4 — Synchronized group playback](#phase-4)
- [Phase 5 — Reliable transfers and Download & Watch](#phase-5)
- [Phase 6 — Optional voice and video calls](#phase-6)
- [Phase 7 — Chat, media and private surprises](#phase-7)
- [Phase 8 — Security, resource use and recovery](#phase-8)
- [Phase 9 — Windows installer and background operation](#phase-9)
- [Approved installer mockup and artwork placement](design/installer-preview/INSTALLER-MOCKUP.md)
- [Phase 10 — Release verification](#phase-10)
- [Test matrix, release decisions and open questions](#release-checklist)

## Product decisions

### The first release

| Decision | Planned behavior |
|---|---|
| Distribution | One downloadable Windows setup EXE. Bundle the app and its required runtimes. No developer tools or terminal for the user. Start with Windows x64. |
| Hosting | One active room per host PC. Each host uses their own ngrok authtoken. Guests need only a link, a PIN and a supported browser. |
| Capacity | Target eight connected viewer devices including the host's viewing device. The local management panel alone does not occupy a seat. Test the limits of video calls and downloads separately. |
| Storage | Local SQLite for settings, progress and saved surprise drafts. No UsFlix account, cloud database, cloud movie storage or analytics service. |
| Public access | ngrok is the only external application service in the default design. The Windows management interface stays private. |
| Direct media | Pion WebRTC on the PC and browser WebRTC on guest devices. No Croc, public torrent trackers, guest redistribution or automatic relay fallback. |
| Calls | Enabled as a room option. Every device starts outside the call. A user must explicitly join, even after a reload or room re-entry. |
| Movie sharing | Off by default. When enabled, any admitted participant can request the selected movie. Show the host that recipients can retain a copy. |
| Compatibility | First target MP4 with H.264 video and AAC audio. Check actual tracks and decoding on each device. No automatic transcoding in the first release. |
| Cost | No required paid calling or file-transfer service in the base design. Internet usage, ngrok quotas and possible distribution costs still apply. |

**The limits matter.** A room can open successfully through ngrok while a direct file or call connection fails. Without external discovery or relay servers, expect the most reliable results on the same network. Some separate networks will have no usable path. A remote viewer with a matching copy can still use synchronized playback. Do not market downloads or calls as working on every network.

### Creator credit and personal-use rights

**Planned policy.** Minarul Hoque is the creator of UsFlix. People can use the app for free with friends. Anyone who wants to sell it, bundle it with a paid product, offer it as a paid service or distribute a rebranded copy must first obtain written permission from the rights holder. Giving credit alone does not grant commercial permission.

**Proposed credit for the installer, About screen and project documentation**

> UsFlix · Created by Minarul Hoque
>
> © 2026 Minarul Hoque. All rights reserved.
>
> Free for personal, non-commercial use.

Confirm the rights holder, applicable years, contact address and final wording before publication. This section describes future licensing work. It does not itself grant a license, record acceptance or change repository access.

| Activity | Intended terms for UsFlix |
|---|---|
| Download, install on personal devices, host private movie nights and join friends | Allow at no charge for personal, non-commercial use. |
| Share the official download link and room invitations | Allow. Keep credentials and private room details out of public release materials. |
| Mirror the installer, redistribute modified builds, sell access or bundle UsFlix with another product | Require prior written permission, subject to applicable law and existing rights. |
| Remove or replace the creator credit, claim authorship of UsFlix, or present an unofficial build as official | Prohibit misleading claims and require preservation of attribution in authorized copies. |
| Reuse third-party libraries, artwork or other separately licensed materials | Follow each component's own license. Preserve required notices and any rights those terms grant. |
| Share a movie or other user content | Users retain their own rights. The app license grants no permission to distribute someone else's media. |

**Scope.** Apply the proprietary terms only to material the rights holder controls. Document original contributions, third-party assets and AI-assisted artwork separately. Preserve independent creators' rights, legal exceptions and prior grants. Copyright protection and authorship rules vary by jurisdiction. The plan does not claim exclusive rights over the idea of synchronized watching. See [WIPO's copyright overview](https://www.wipo.int/en/web/copyright).

### Room defaults

| Setting | Initial value | Host options |
|---|---|---|
| Name and capacity | Movie Night, eight viewer devices as a test target | Rename and lower capacity within tested limits |
| Access | Random expiring guest link, separate four-digit PIN | Rotate link or PIN, require approval, lock room, remove participants |
| Movie downloads | Off | Enable, stop all transfers, limit concurrent transfers and total upload |
| Playback authority | Host controls the shared clock | Allow all guests or selected participants to control playback |
| Readiness | Start with ready viewers after host confirmation | Wait for everyone or exclude a viewer who is still preparing |
| Late joining | On | Close admission or allow a viewer to catch up |
| Disconnects | Keep playing for remaining viewers | Pause after a grace period if a selected viewer disconnects |
| Buffering | Pause together for an active viewer who runs out of playable video | Let that viewer catch up independently or have the host continue |
| Chat and reactions | On | Disable separately, silence notifications locally |
| Calls | Voice and video available, nobody joined | Disable calling, allow voice only, or allow voice and video |
| Call devices | Microphone muted, camera off | Only the device owner can enable either |
| Windows behavior | Close to tray while hosting, startup with Windows off | Choose startup and sleep-prevention settings, explicitly quit |

### A movie night from beginning to end

1. **First launch.** Install UsFlix, choose Create Room or Join Room. Only hosts need ngrok setup. Explain which traffic goes through ngrok, how to replace or forget the key, and why the host computer must stay online.
2. **Create.** Enter a display name, select one file on the PC, preview picture and sound, review room permissions and choose whether to allow downloads. Generate a fresh PIN. Keep the file private until the room is opened.
3. **Invite.** Confirm the public address reaches this session. Show Copy guest link, guest QR and PIN separately. Provide a distinct, single-use host-device pairing action for the host's phone. Never put administrator access in the guest QR.
4. **Choose where to watch.** The host can play in the main panel, pair their phone, or keep the PC in the tray as a server. A paired phone can control the room without receiving a movie. To watch on the phone, use a local copy or an explicitly authorized host-device transfer.
5. **Join.** A guest opens the link or QR, enters a display name and the PIN, and waits for approval if enabled. Show the selected title, duration, size, compatible playback choices and available storage. No call connection, camera or microphone prompt.
6. **Prepare.** Offer the choices below. Keep watching, downloading and call membership independent. Someone can be downloading while another person is already watching.
7. **Start.** Show who is ready, buffering, downloading, disconnected or watching. The host starts from the beginning or resumes a saved position. Everyone included in the start sees the same countdown.
8. **Watch.** A late viewer prepares near the current shared position. A participant can start or accept a call, decline it, or leave it without changing playback. Room controls remain usable while downloading.
9. **End.** Stop accepting joins and transfers, disconnect calls, save progress, expire access, clear temporary room content and close ngrok. Preserve existing local originals and user-saved downloads. The next room gets fresh credentials.

### The guest's three movie choices

| Choice | When available | When playback can begin |
|---|---|---|
| **Choose my local file** | Always | After local matching and a picture and sound check. Nothing uploads from the guest. |
| **Download & Watch** | Recommended when sharing is enabled, a direct path works, storage is adequate and the player supports progressive playback | After the requested scene has verified, decodable audio and video buffered. The rest downloads during playback. |
| **Download first** | When sharing and local storage work, even if progressive playback is unavailable | After the full file passes verification. Load it inside UsFlix automatically where possible. Otherwise offer a manual file picker. |

**Example.** A friend joins 42 minutes into a two-hour movie. Fetch the movie index and the keyframe just before the current scene, then the next playable section. Once ready, recheck the live room position and join there. Retrieve the missing first 42 minutes at lower priority. If the connection cannot keep up, offer more buffering or Download first. No one has to rewind for the new arrival.

## System design

### What stays and what changes

The [original plan](PROJECT-PLAN.md) and [handoff](HANDOFF.md) describe a two-person app. The current server has two single-use seats, verifies local copies using samples and duration, and offers an optional external download link. The new design keeps the server clock, reconnect logic, local player, tests and private dashboard separation. It replaces the fixed seats and external movie link.

| Component | Responsibility and boundary |
|---|---|
| Tauri desktop shell | Trusted local UI, native file picker, secure credential storage, tray, process lifecycle and Windows power management. Remote pages receive no native desktop privileges. |
| React interface | Shared room player and controls across WebView2, desktop browsers and phones. Mobile-specific layout and capability checks. |
| Bundled Node.js server | Express, Socket.IO, admission, authoritative timeline, signaling, text chat, session cleanup, local SQLite and the ngrok SDK. |
| Bundled Go service using Pion | Read the approved file, enforce transfer authorization, manage direct connections, throttle data and forward participating call tracks when enabled. No public file-server route. |
| Private local communication | The desktop shell starts and supervises both processes. Use authenticated per-launch local IPC, preferably a current-user Windows named pipe. Pass opaque file IDs to viewers. Only trusted local components resolve the selected source. |
| Browser storage | Use a dedicated worker and origin-private storage where supported. Retain verified ranges across interruptions when the device permits. Provide an explicit Save a copy option. |

### Where each byte goes

| Traffic | Route | Failure behavior |
|---|---|---|
| Page assets, room admission, session checks, playback clock, small text events and WebRTC negotiation | Guest HTTPS or WebSocket through ngrok to the public room listener | Show connection state, refresh the authoritative snapshot on recovery and reject stale commands. |
| Host's own PC playback | Local authorized file access | No round trip through ngrok. Report a moved, changed or unavailable source. |
| Movie chunks and optional attachments | Encrypted WebRTC data channel directly between PC and viewer | Stop or retry with permission. Offer local file selection. Never tunnel movie bytes through ngrok. |
| Voice and camera tracks | Dedicated WebRTC media connections for people who explicitly join | Degrade video first, then offer voice only. If no path exists, leave the movie and text chat usable. |
| Settings, history, key, draft surprises and their private images | Host PC only until an authorized release or action | Redact diagnostics. Never export these with an installer. |

The host PC is trusted for media it forwards. WebRTC protects each connection. A host-based forwarding service is a participant in that trust boundary. Standard ngrok HTTPS also terminates at the ngrok edge. Avoid promising that the whole room is end-to-end encrypted. Direct peers can learn network addresses. Explain this before enabling direct communication. See [ngrok's traffic model](https://ngrok.com/docs/agent-sdks/embed-in-your-product) and [WebRTC data channels](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Using_data_channels).

### State and ownership

- **Room** — unique session ID, access generation, open or locked state, settings, selected movie version and authoritative clock. The PC owns all changes.
- **Participant and device** — stable per-room IDs, display name, role, permissions, connection status and device capabilities. A display name never grants privileges. Separate controller-only devices from viewers.
- **Movie** — opaque version, approved display name, size, duration, tracks, sampled fingerprint and verification manifest. Keep source paths on the PC. A guest's selection cannot replace the room movie.
- **Playback** — revision, shared time, reference timestamp, play state, speed, selected viewer set and reason for a hold. A single server decision resolves simultaneous commands.
- **Transfer** — participant, movie version, authorization generation, verified ranges, pending requests, throughput, playable buffer and state. Treat paused, interrupted, revoked and completed as different outcomes.
- **Call** — separate call ID, invitation, participant consent, published tracks and subscriptions. A data channel for downloads never creates a call or grants microphone access.
- **Conversation and surprises** — sender ID, room epoch, delivery ID and explicit recipients. A participant reconnecting under a new identity cannot inherit another person's private content.

### Shared rules for every phase

1. Validate permissions on the server and recheck them at the point where bytes or tracks are sent. Invalidate old grants on removal, movie change, room end or permission change.
2. Keep only the public room listener behind ngrok. Never expose a raw filesystem, local admin port, helper control API, unrestricted proxy or directory listing.
3. Start every session with a fresh room ID. Reject stale invitations, transfers, playback actions and call signals even when the ngrok hostname is unchanged.
4. Keep the movie player mounted while switching panels. Preserve the existing safeguards for sound activation, rapid seeks, drift correction and private surprise delivery.
5. Record measurable results for each phase. An untested platform stays marked unverified. Keep working local-file playback available if an optional feature fails.

## Build order

| Phase | Depends on | Output required before moving on |
|---|---|---|
| 1 | Current app and test fixtures | Evidence for connectivity, media playback, calls, packaging and redistribution |
| 2 | 1 | Secure multi-device room with membership and capability checks |
| 3 | 2 | Desktop host can pick a movie, invite people and hand controls to a phone |
| 4 | 2–3 | Working group movie night using identical local files |
| 5 | 1, 3–4 | Resumable downloads, then progressive playback and seeking |
| 6 | 1–4 and shared WebRTC lifecycle from 5 | Explicit voice and video calls that coexist with playback |
| 7 | 2, 4–6 | Group chat, direct attachments and private surprise delivery |
| 8 | 2–7 | Verified isolation, bandwidth budgets, recovery and cleanup |
| 9 | 1, 3, 8 | Signed release candidate or clearly labeled internal test installer |
| 10 | 9 | Compatibility report, documented limits and release decision |

The first useful milestone is phase 4. A group can watch local files together even if direct transfers cannot reach a particular network. Phase 5 has two independently testable milestones so full downloads remain available when progressive playback needs more work.

## Phase 1

### Prove the difficult parts before rebuilding the interface

**Goal.** Decide which network, device and file combinations can actually support the experience. Keep prototypes isolated from the existing release.

- [ ] Record the baseline for the current two-person app. Repeat access, restart, timeline, chat and surprise tests. Investigate parallel startup timeouts and the transient Connecting status assertion. Keep a serial run for comparison.
- [ ] Set up short and long, authorized test videos with visible timecodes and audible sync markers. Include 2, 5 and 10 GB files, MP4 indexes at the front and end, variable bitrates, long keyframe intervals, unsupported audio and damaged files.
- [ ] Prove one Pion host can send verified data to two simultaneous browsers. Start with the same Wi-Fi, then separate home networks, Wi-Fi to cellular and a restricted network. Test IPv4 and IPv6 where available. Record successes and failures, selected route, setup time and throughput without logging addresses.
- [ ] Use no external ICE servers in the default trial. Verify the actual outbound connections. An empty ICE server list typically limits reachability to local peers. Test the failure message and local-file fallback as carefully as the success path. See [ICE server configuration](https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/RTCPeerConnection) and [TURN requirements](https://webrtc.org/getting-started/turn-server).
- [ ] On real Android Chrome, iPhone Safari and Windows WebView2, prove local playback, random-access storage, readback, partial playback, a forward seek to missing data, a backward seek and recovery after backgrounding. Check sound as well as picture.
- [ ] Compare ordinary MP4 and fragmented MP4 playback. Prototype an index reader and remuxer such as [MP4Box.js](https://github.com/gpac/mp4box.js). Verify timing, memory and licensing before selecting it. Do not require the host to modify the original.
- [ ] Run one opt-in audio call and one opt-in camera call during video playback and an active file transfer. Test echo, Bluetooth, permission denial, screen locking and audio interruption. Record whether the movie continues.
- [ ] Smoke-test the proposed desktop package on a clean Windows account. Prove the bundled Node runtime can load SQLite and the correct native ngrok module, and that the Pion helper exits with its owner.
- [ ] Prototype the [approved installer layout](design/installer-preview/INSTALLER-MOCKUP.md) in the setup process itself. Check whether a custom NSIS page can render the artwork, accessible controls and live progress before WebView2 is available. If a separate setup window is needed, keep the single-EXE distribution and test cancellation and failure reporting end to end.
- [ ] Review the [ngrok SDK license](https://github.com/ngrok/ngrok-javascript) separately from the [service terms](https://ngrok.com/tos). Confirm with ngrok how the own-account distribution clause applies to the embedded SDK. Resolve any required permission or supported integration before distributing it publicly.

**Ownership and licensing review**

- [ ] Keep dated source history, original design files, artwork provenance and contributor permissions. Confirm which rights Minarul Hoque holds before applying the notice. Review the name and heart-and-play logo for conflicting marks and consider trademark registration in intended markets.
- [ ] Prepare a proprietary personal-use `LICENSE` for project-owned materials, a `COPYRIGHT` notice, a versioned `EULA.md` for the distributed app and `THIRD_PARTY_NOTICES.md` for bundled dependencies. Define whether the source license permits personal local builds. Have the terms reviewed for the intended jurisdictions before distribution.
- [ ] Add the creator line, official download link, license summary and a contact method for commercial permissions to the README. Keep the terms consistent across the source, installer and app.
- [ ] Decide separately whether to make the source private and publish installers, notices and checksums through a public releases repository. Change visibility only with explicit owner approval. [GitHub's repository licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository) explains public viewing and forking rights and why existing copies can remain after a visibility change.

**Evidence so far.** The existing build and 27 tests passed with test files run serially. Parallel runs had timing failures. A third client reusing the guest invite received HTTP 403. Two 2 MiB transfers succeeded inside one desktop browser using test data. These checks have not validated Pion, real ngrok, separate networks, physical phones or full-length progressive playback.

**Exit decision.** Produce a device-by-network results table and a list of supported playback modes. If separate-network tests fail in strict mode, explicitly label remote transfers and calls as best effort. If reliable remote media is essential, present the separate decision to permit optional STUN for discovery and TURN for relaying. Do not enable them silently. Continue work on group playback with local copies.

## Phase 2

### Replace fixed seats with secure group rooms

**Primary areas.** [Room types](shared/room.ts), [server and admission](server/main.ts), [timeline](server/timeline.ts), [join screen](client/app.tsx), [access tests](tests/access.test.mjs).

- [x] Replace the fixed host and guest pair with a participant registry. Split participant identity, device role and permissions. Introduce a protocol version and require old clients to refresh when incompatible.
- [x] Generate a high-entropy invitation per room and a random four-digit PIN including leading zeros. Exchange the invitation and PIN on an explicit Join action. Remove invitation fragments from the address bar. Never log credentials or place the PIN in the shared URL.
- [x] Keep the guest invitation reusable until expiry, rotation, lock or room end. Propose one hour initially with easy renewal. Use a distinct, short-lived, single-use host pairing token confirmed on the PC.
- [x] Add rate limits per source and room, escalating delays, generic errors and recovery from temporary lockout. Test an initial limit of five failed attempts per source in five minutes and tune for shared household networks. Use [OWASP throttling guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#login-throttling).
- [x] Issue a unique revocable session per admitted device. Keep secure, HTTP-only, same-site cookies, host and origin checks, explicit socket authorization and bounded request sizes. Validate signaling targets and every privileged command.
- [x] Handle approval, capacity, duplicate tabs, name collisions, reconnect grace, lock, kick and room-scoped blocking. Removing a device revokes its existing credentials. A shared link can be forwarded, so offer link rotation and host approval to prevent re-entry under a new name.
- [x] Scope chat identity, progress, delivery acknowledgments and private surprise access to the new IDs. Maintain the two-person experience while group-specific features are completed.

**Acceptance.** Host plus two independent guests join through one guest link. An eighth tested device can join and the next sees a clear capacity message. Test simultaneous final-seat requests, preview bots, expired PINs or links, reconnects, revoked sessions and forged role claims. Guests cannot read host-only settings or drafts. No call permission requests occur.

**Built, with these practical changes.** The invitation lasts 12 hours instead of one, because people get invited in the afternoon. A PIN is blocked after 50 wrong tries in one room. The host always keeps a place, so a full room is the host and seven guests. Covered by `tests/access.test.mjs` and `tests/group.spec.mjs`.

## Phase 3

### Build the host dashboard and movie selection flow

**Primary areas.** [Current dashboard](server/desk.html), [dashboard behavior](server/desk.js), [startup](server/startup.ts), [address management](server/address.ts), [history](server/history.ts), plus a new Tauri shell.

- [x] Build the local home view around Create Room, Join Room, Continue Watching, Settings and server status. Retain the visual style of the existing player. Share reusable React components between desktop and browser views.
- [ ] Add **Settings → About & credits** on desktop and an accessible **About UsFlix** entry for browser guests. Display the creator, copyright, installed version, personal-use terms, commercial permission contact and third-party notices. Keep the credit accessible without an overlay on the movie. Make the installed terms readable offline. **Open: contact address and full license texts.**
- [x] Use a native single-file picker. Open the file read-only, inspect size, seekability, duration, tracks and sampled fingerprint, and preview picture and sound. Handle cancel, missing files and removable drives cleanly. Never copy or rewrite the whole movie to start a room.
- [x] Generate a versioned movie descriptor. Only the local service knows the file path. Present an editable display title so the host can keep the original filename private. Replacing the movie requires confirmation and invalidates old buffers, grants and readiness.
- [x] Provide a private local playback source with seek support. If using loopback byte-range requests, scope them to a single file and local authenticated session. Never register this route on the public listener.
- [x] Keep ngrok setup in the local shell. Store the authtoken under the Windows user with [DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata). Support change, forget and invalid-key recovery. Show connection progress and verify the endpoint before exposing links.
- [ ] Replace the external movie URL field with sharing settings. Show invite, QR, PIN reveal, participant names, who is watching, who controls playback, transfer progress, bandwidth, pending approvals and room lock. **Done except transfer progress and bandwidth, which arrive with phase 5.**
- [x] Separate Watch on this PC, Pair my phone and Host only. A paired phone can receive scoped playback and surprise controls. Keep token setup, local file browsing and machine settings exclusive to the PC. Require confirmation to hand off or revoke controls.
- [x] Explain the ngrok first-visit page and offer to reopen the original invitation if a fragment is lost. A guest can paste a complete invitation into the desktop Join Room flow without entering an ngrok key.

**Acceptance.** Host on PC, host on phone and unattended tray hosting all work. A controller-only PC never blocks readiness. A guest cannot pair as host using the guest QR. Starting a second app instance opens the existing dashboard without resetting room state. Replacing the movie leaves the original file untouched.

**Built as a page in the browser, not yet as a Windows app.** The Tauri shell and its tray need Rust and the Visual C++ build tools, several gigabytes, and nothing on the dashboard depends on them. They move to phase 9, where the installer needs them anyway. Until then, unattended hosting means leaving the UsFlix window open. The Windows file window and key protection run in the small Go helper.

## Phase 4

### Deliver synchronized group playback with existing local copies

**Primary areas.** [Player engine](client/player.ts), [cinema](client/Cinema.tsx), [screen controls](client/Screen.tsx), [timeline](server/timeline.ts), [history](server/history.ts) and [sync measurement](tests/sync-check.mjs).

- [x] Move duration, current movie and saved position to the room. Match each guest independently against the host's size, duration and five sampled regions. A sample match is a quick compatibility check. Full downloaded copies require full verification in phase 5.
- [ ] Make the local, completed-download and partial-download sources use one playback interface. Each reports whether it can play at the target time, buffered seconds ahead, seek availability, sound confirmation and errors. **Done for local files and the PC’s own movie. Downloads arrive with phase 5.**
- [x] Keep picture and sound confirmation as a user gesture. Detect blocked autoplay and unsupported tracks. Offer Choose another file or a local retry. A wrong file on one phone cannot reset everyone else's clock.
- [x] Implement the lobby with per-device readiness and a host-selected starting group. Reserve the countdown for viewers actually watching. Starting without a slow guest must be intentional. A late joiner receives the latest revision and joins once locally ready.
- [x] Keep the PC authoritative. Validate command ID, session, role, movie version and last revision. Serialize play, pause, seek, break, resume and shared speed changes. Reject stale commands with a fresh snapshot. Coalesce rapid skips and preserve end-of-movie handling.
- [x] Estimate clock offset from low-latency samples. Retain the initial three-second countdown. Start with no correction below 100 ms, a temporary 3% rate adjustment for sustained 100–500 ms differences and a single seek for larger gaps. Apply corrections relative to the selected shared speed.
- [x] Distinguish user actions from buffering, hiding a tab, receiving a phone call and losing connectivity. A guest device event must not masquerade as an authorized group pause. Apply the host's buffering and disconnect settings separately.
- [x] Add ±10-second skips, volume, mute, elapsed and remaining time, keyboard shortcuts, mobile touch lock, landscape view, fullscreen, picture-in-picture when supported, manual resync, connectivity and participant statuses. Preserve double-tap hearts. Make double-tap seeking an alternative gesture setting.
- [x] Support local WebVTT subtitles first, then validated SRT import. Keep captions, track choice and volume local. Show alternate audio only where the device exposes it. Report unsupported controls clearly. Avoid injecting subtitle HTML.
- [x] Keep local progress by movie identity, update on pauses and periodically while playing, clear finished positions, offer Start over and Continue together, and provide Clear history. Never persist the source path by default.

**Acceptance.** Run two-, three-, four- and eight-viewer scenarios. Verify simultaneous commands, permission changes, late join, reconnect, reload, bad file, controller handoff, host-only operation, lock screen and room restart. For a stable 20-minute run, target a maximum gap between active viewers below 200 ms in at least 95% of steady-state samples. Report stalls, seeks, recovery gaps and exclusions separately. Verify visible timecodes on actual phones.

**Built, with these practical changes.** Control is either for everyone or only for the host. A list of selected guests was left out as more setting than it is worth. A slow device is waited for 15 seconds and a lost one only in a room of two, without separate settings. A voice message pauses the movie only in a room of two. A choice of audio track is not shown, because Chrome does not offer one. The host's phone can be only a remote control.

**Measured on one PC on December 24, 2026.** Groups of 2, 3, 4 and 8 for 15 seconds each: 100% under 200 ms, worst 27 ms, no stalls. A full 20-minute run was left for the final test. Repeat with `tests/group-sync.mjs`. Real phones and separate networks are not measured yet.

## Phase 5

### Deliver reliable file sharing, then playback during download

**Primary areas.** New Pion transfer service, authenticated signaling in the room server, browser storage worker, playback source adapter and transfer controls. Keep public room events small. The current Socket.IO message limit should never be raised to accommodate movie bytes.

### 5A · Download first

1. **Authorize.** The viewer explicitly requests a transfer. Check room membership, download permission, movie version, capacity and available storage. Issue a short-lived grant bound to the recipient and file version. Limit pending offers and concurrent senders.
2. **Connect.** Exchange only authorized WebRTC negotiation messages through the room server. Establish an encrypted reliable data channel to the PC. Show Checking connection, Connected directly or Direct transfer unavailable. Give each attempt a timeout and an explicit retry.
3. **Read and verify.** Stream from a stable source handle, hash chunks incrementally and compute the final file digest in a bounded background job. Use 64-bit file offsets. Start experiments with 1 MiB verification chunks split into data messages of at most 16 KiB or the smaller negotiated limit. Keep the index and metadata paged for large files.
4. **Control memory.** Apply bounded send buffers, receiver credits, acknowledgments after durable writes, per-viewer quotas and backpressure. Avoid storing entire files in memory. Use an initial two simultaneous transfers with a visible queue. Measure before increasing it.
5. **Write safely.** On desktop, use an approved destination and temporary partial file. On supported browsers, use [origin-private storage](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system) and [worker-based random access](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemSyncAccessHandle). Check space, allow overhead and handle quota failures during writing. Do not expose a partially verified file as complete.
6. **Resume.** Track a bitmap or ranges of verified chunks. After reconnection, refresh authorization, verify source identity and request only missing or invalid chunks. Resume after a reload only when storage, origin and room authorization still match. A browser can evict data or suspend work in the background. See [WebKit storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/).
7. **Finalize.** Check total length and full digest before marking complete. Automatically load the verified file into the existing player when possible. Offer Save a copy, Keep in UsFlix where supported and Delete. A browser cannot silently select an arbitrary file from Downloads. Provide a manual fallback using the [file picker](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/file).
8. **Revoke.** On disable, kick, movie replacement or room end, invalidate grants, close channels and stop scheduling reads. Cancel queued requests. Make incomplete content ineligible for playback after revocation. Explain that previously received bytes and saved copies cannot be remotely recalled.

**Viewer controls.** Show total size, verified bytes, speed, estimated remaining time, available storage, pause, resume, retry and cancel. Distinguish Pause download from Pause movie. Offer deletion of partial data on cancel. A disabled transfer must never silently resume after permissions change.

**Host controls.** Show each recipient, speed, percentage, queued status, total upload, upload limit, concurrency and Stop sharing. Estimate aggregate demand before starting multiple transfers. Four complete 2 GB downloads require roughly 8 GB of host upload before overhead.

**5A acceptance.** Transfer 2, 5 and 10 GB files with identical final digests. Include offsets above 4 GiB, a disconnect at 60%, a corrupt chunk, a changed source, low disk space, two concurrent viewers and a queued third viewer. Demonstrate bounded memory, useful retry messages and no movie bytes on the ngrok route. Disable downloads mid-transfer and verify no new chunks are sent.

### 5B · Download & Watch

**Goal.** Play the requested scene from verified bytes while the original file continues downloading. A percentage downloaded alone cannot determine readiness.

| Step | Planned implementation |
|---|---|
| Inspect | Read the MP4 index even when it is at the end of the file. Map movie time to keyframes, audio samples and byte ranges. Validate codec, timestamps and track layout. |
| Select player | Probe actual codecs and use Media Source Extensions or Managed Media Source where supported. Confirm with a real initialization segment, decoded picture and audible sound. |
| Prepare | Request the initialization metadata, the nearest preceding keyframe and matching audio. Create valid fragmented MP4 segments for the player as needed. Preserve the original bytes separately for exact file recovery. |
| Buffer | Track contiguous verified and decodable time ahead of the playhead. Start by targeting 30–60 seconds of media, adjust for bitrate and measured throughput, and cap by remaining duration. Show a time estimate separately. |
| Schedule | Prioritize player initialization, current scene and near-future ranges. Fill gaps and the rest of the file at lower priority. Keep downloading while the movie is paused unless the user pauses the transfer. |
| Seek | Cancel obsolete priorities, retain valid cached chunks, request the new keyframe range, flush incompatible queued segments and join at the latest shared target. Ignore completions from older seeks. |
| Recover | If an included viewer runs dry, apply the room's buffering policy. Show who is buffering. Resume a group hold only if no newer manual pause or seek superseded it. Let the host continue without a stalled viewer. |
| Finish | Evict old decoded segments from the playback buffer while retaining verified file chunks. Complete full verification in the background. Avoid restarting the movie when the final byte arrives. |

Use the [MP4 segment specification](https://www.w3.org/TR/mse-byte-stream-format-isobmff/), [codec support checks](https://developer.mozilla.org/en-US/docs/Web/API/MediaSource/isTypeSupported_static) and [WebKit's Managed Media Source guidance](https://webkit.org/blog/14735/webkit-features-in-safari-17-1/). Ordinary MP4 byte slices cannot simply be appended to the player in arbitrary order.

**Capacity example.** A decimal 5 GB, two-hour file averages about 5.6 Mbps. Three simultaneous real-time downloads need at least 16.7 Mbps of sustained aggregate host upload at that average, plus room for bitrate peaks, network overhead and calls. If throughput is below consumption, increase the initial buffer or recommend downloading first. The 30–60 seconds refer to movie time in the buffer, never a promised waiting time.

**5B acceptance.** With bandwidth above the media rate, start the synchronized movie before the full file is received. Prove it with verified byte counts, first-frame timing and audio. Repeat with an end-index MP4, a late join at 70%, a seek beyond the buffer, a rewind, an interruption, slow storage and a constrained connection. Confirm the final file still matches the original. If an otherwise playable device cannot use progressive playback, keep Download first. If the codec itself cannot play, show a compatibility error before wasting a full download.

**Built, with these practical changes.** The sampled file fingerprint, the total size and the SHA-256 of every chunk identify a download. A grant is simply the current room membership, movie and permission, checked for every connection, so there is no separate token that could outlive them. Phones store the movie in browser storage. **Save a copy** writes an ordinary file. Free space is checked before the download and reported only when it is too small. The playback buffer fills as far as the arriving data allows, and a hint compares the measured speed with the movie instead of blocking the start. Playback keeps the streaming source to the end, so the last byte never interrupts it.

**Tested on one PC on December 24, 2026.** Index at the start and end, long keyframe gaps, a jump beyond the buffer, many quick jumps, a reload at 40%, a queue, pause, withdrawal, an unsupported codec and no direct path. Saved files are byte-identical. Offsets above 4 GiB are covered in the helper only. Whole 2 to 10 GB transfers, a full disk and real networks remain for the final test.

## Phase 6

### Add optional live voice and video calls

**Non-negotiable.** Joining, watching, downloading, reconnecting to the room or receiving a call invitation never joins a call. Prior browser permission does not count as consent to a new call.

| Action | Expected result |
|---|---|
| Open room or start playback | No call connection, media subscriptions, device capture or permission prompt. |
| Another participant starts a call | Show an unobtrusive invitation with Join voice, Join video and Dismiss. No remote audio plays. |
| Choose Join voice | Join as a listener with microphone muted. Request microphone access only on explicit unmute or push-to-talk. |
| Choose Join video | Join with local camera off and microphone muted. Make the preview and Turn on camera action clear. Never enable a camera on behalf of another user. |
| Enable microphone or camera | Request only that device. On refusal, explain how to retry and leave the movie running. |
| Stop camera or leave call | Stop the applicable capture tracks and release hardware. Leaving removes subscriptions, media connections and call UI. Keep movie and downloads running. |
| Call drops, page reloads or user rejoins | Return to a disconnected state and offer an explicit Rejoin. Do not restore microphone or camera automatically. |
| Host disables calls, participant is removed or room ends | Tear down affected tracks and connections immediately. Clear pending invitations. |

- [x] Use a separate call signaling namespace and dedicated media peer connections. Allow one optional group call per room. Reject media offers and subscriptions without current call membership.
- [x] Evaluate host-based selective forwarding with Pion. Each participating device sends its own media to the host, which forwards selected tracks to consenting participants without decoding every video. Hosting alone never activates the PC's own microphone or camera.
- [x] Start with voice, then add adaptive video targeting 360p thumbnails. Prioritize active speakers, reduce frame rate and resolution under load, and offer audio-only fallback. Measure before promising an eight-camera call.
- [ ] Budget host upload explicitly. With four remote callers each sending 0.5 Mbps video and each subscribing to the other three, forwarding all streams requires about 6 Mbps outbound video on the PC before audio and overhead. Limit visible subscriptions on phones.
- [ ] Add mute, deafen, push-to-talk, front/back camera switching, per-person volume where supported, draggable or minimized tiles, participant list and explicit Leave call. Keep capture indicators visible even when tiles are hidden.
- [ ] Support echo cancellation and noise suppression when available. Lower local movie volume during speech if enabled, then restore the previous volume. Do not change shared playback speed or position for a call.
- [x] Coordinate voice-note recording with live microphone use. Require a separate action to record a note. Avoid sending a private recording into the call. Handle device unplug, Bluetooth changes, OS interruptions and late permission responses after leaving.
- [x] No server recording, saved call content or automatic capture. Use only secure browser contexts and explicit [media permission requests](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).

**Acceptance.** Instrument capture requests, active tracks and media subscriptions. Start with permissions already granted and prove zero capture or call traffic on room entry, transfer start, invitation, decline and reload. Test two, four and eight room occupants with different call subsets. Verify voice-only, camera-only, permission denial, call teardown, phone interruptions and bandwidth contention. Measure call quality and movie drift together. Publish the tested simultaneous camera limit separately from room capacity.

**Built, with these practical changes.** One **Join call** replaces Join voice and Join video, because both start with the microphone and camera off. Showing other cameras is a choice inside the call. Four cameras at a time are allowed. Under heavy loss the PC pauses the cameras for that person and keeps the voices. Hold to talk stays the voice message, and in a call people unmute instead, so one button never means two things. People who talk are marked but not given more bandwidth, because four small cameras need little. Tiles are not draggable. They hide with **Show other people’s cameras**.

**Tested on one PC on December 24, 2026.** Three browsers with voice and camera during a movie, and four connections in the helper. No capture and no connection before joining, on an invitation, after declining or after a reload. Removal, ending the room, turning calls off and a refused microphone. Eight people, four cameras at once, echo, Bluetooth and phone interruptions are not tested yet.

## Phase 7

### Preserve chat, media and private surprises for groups

**Primary areas.** [Chat](server/chat.ts), [outbox](client/conversation.ts), [voice notes](client/Voice.tsx), [surprise delivery](server/surprises.ts) and [guest reveals](client/Gifts.tsx).

- [x] Replace role-only sender IDs with room-scoped participant and message IDs. Preserve ordering, duplicate suppression, outbox retries, unread counters, emoji reactions, double-tap hearts, quiet mode and bounded room history.
- [x] Show display names, clear self and other labels, keyboard-safe mobile layouts and accessible controls. Opening chat, viewing photos or minimizing a call must preserve the mounted movie element.
- [ ] Keep text and small control events on Socket.IO. Send photos, local GIFs and voice notes over approved direct channels when available. Validate actual media types, dimensions, sizes and duration. Bound per-recipient queues and cache sizes.
- [x] When a direct attachment route is unavailable, preserve text chat. Offer a clearly labeled host setting for limited small attachments through ngrok, off by default. Show approximate costs before enabling it. Never apply this exception to movie data or live calls.
- [x] Preserve hold-to-record, slide to cancel and explicit playback of voice messages. Keep the existing pause-and-resume option for two viewers. For groups, default to local listening with movie volume lowered. A shared pause requires playback authority and a matching revision before resuming.
- [x] Add an explicit recipient choice to surprises. Default to the intended guest in a two-person room. In a group require a named recipient or an explicit group selection. Freeze the recipient list at scheduling time. Never silently redirect a private gift after someone leaves.
- [x] Preserve host-only drafts, preview, timed release, skip on forward seek, no duplicate reveal after rewind, retry with a stable delivery ID, per-recipient confirmation and deliberate resend. No filenames, previews or unreleased photo bytes reach other participants.
- [x] On participant changes, revoke removed identities and clear their pending access. Preserve room history for remaining members. On room end, clear room messages and delivered items, return unsent plans to private drafts and remove only owned temporary photos.

**Acceptance.** Rehearse a two-person night and a group with at least three guests. One recipient receives a private gift, others cannot infer its existence. Verify shared gift retries independently, message delivery after reconnect, voice notes during a call, disabled attachments, rapid reactions during a seek and cleanup across successive rooms.

**Built, with these practical changes.** Photos, GIFs and voice messages keep using ngrok instead of separate direct channels, so the third point stays open on purpose. They are small, and a direct channel would fail between many networks and need a permanent connection for every guest. For the same reason they are on by default, not off. The dashboard shows how much they have used, the host can turn them off, and they stop by themselves at 200 MB for each room. Movies and calls still never use ngrok. A gift for several people is delivered to each of them separately, and nobody sees who else received it. A gift without a name returns to the drafts when a guest leaves.

**Tested on one PC on December 24, 2026.** A host and three guests: a gift for two, a retry for one of them, taking back a gift that only some have, a voice message that lowers one movie, sixty reactions during a jump and a room without extras. The iPhone volume fallback and real ngrok data use are not tested yet.

## Phase 8

### Secure the application and control resource usage

Security checks belong in every earlier phase. Use this phase to test the complete system under failure and load.

### Security and retention

| Data | Planned handling |
|---|---|
| ngrok authtoken | User-scoped protected storage, no logs, crash dumps, renderer readback or guest responses. Offer Replace and Forget. |
| Invitations, PINs, session secrets, transfer grants and call membership | Memory only. Revoke at the applicable lifecycle event. Renewing a guest invitation need not eject active guests. |
| Source movie | Read-only access to the one explicitly selected file. No automatic sharing of sidecar files, neighboring files or other folders. |
| Movie history | Local SQLite, minimal identity and playback position, user-controlled clearing. Use a generic label unless the host opts into storing a title. |
| Chat, voice notes, transient media and received surprises | Bounded memory or tracked temporary storage. Clear on room end and clean abandoned app-owned artifacts after a crash. |
| Draft surprises | Persist on the PC under the user's private app-data directory. Keep private attachments until deleted, sent or explicitly discarded. |
| Guest downloads | Separate temporary cache from explicitly saved copies. Show storage use and Delete controls. Explain browser eviction, private browsing, origin changes and limits on remote deletion. |

- [x] Enforce origin and host checks, content security policy, restricted desktop capabilities, server-side role checks, safe filenames, bounded range requests, replay protection and per-user limits. Separate desktop administration from public content even when both use the same PC.
- [x] Restrict helpers to the current Windows account. Reject untrusted executable paths and production test overrides. Verify crash recovery never reopens a public room or resumes camera capture.
- [x] Make diagnostics local, optional and redacted. Include connection type, failure category, queue size, transfer rate, buffer depth, clock drift and resource use. Exclude tokens, room secrets, raw negotiation payloads, private message text, media and full paths.

### Bandwidth and reliability

- [ ] Measure ngrok usage for one join, reconnects, polling fallback, eight viewers, one hour of chat, attachment fallback and a full movie night. Track requests separately from bytes. Compare local estimates with the host's actual provider dashboard.
- [x] Budget against the [published ngrok free limits](https://ngrok.com/docs/pricing-limits/free-plan-limits), currently 1 GB outbound and 20,000 HTTP requests per month. Recheck before release. Treat local counters as estimates of this app's traffic. Warn at proposed 75% and 90% of the configured budget. Avoid requesting a separate ngrok API credential.
- [x] Compress public assets and cache content-hashed static resources only. Keep private responses uncached. Prefer WebSockets, bound reconnect retries and diagnose expensive polling. Ensure cached assets cannot retain room credentials.
- [x] Reserve capacity for room commands and intelligible voice. Reduce call video quality, slow bulk transfers and limit concurrency before the link saturates. Prioritize current playback ranges over filling distant gaps. Explain when capacity is insufficient.
- [ ] Benchmark idle, hosting-only, local playback, concurrent transfers, voice, camera and combined workload. Record CPU, resident memory, disk I/O, upload, stalled frames, heat and battery effects. No video decoding while purely hosting. Verify memory does not grow proportionally to file size or repeatedly opened rooms.
- [ ] Simulate expired quotas, dropped sockets, unavailable ngrok, sleep and wake, stale browser tabs, lost file handles, worker crashes, disk exhaustion and unexpected process exit. Distinguish a short outage from a final room close. On loss of authorization, stop media after a bounded grace period. Revalidate before resuming a download. Calls require manual re-entry.

**Built, with these practical changes.** ngrok counts what it sends to phones and to the PC, so the estimate adds both directions. Only the free plan has a request limit. One address may make 300 requests a minute, and one person may fetch 100 MB of photos, GIFs and voice messages in ten minutes. During a call the movie leaves room for the voices and cameras but keeps at least a quarter of its speed. A device that lost the room for two minutes stops receiving the movie and may ask again. If the PC sleeps, the movie waits where people last saw it. If the disk is full, the evening goes on and the dashboard says that places are not saved. The report is made only when the host asks for it.

**Tested on one PC on December 24, 2026, with a stand-in for ngrok.** Strange messages, a second room after the first, a frozen server as a stand-in for sleep, a write-protected database, and a report searched for private words. A first visit costs about 0.3 MB instead of 2.6 MB. `node tests/ngrok-use.mjs` repeats the measurement.

**Open.** The real numbers on the ngrok website, real Windows sleep, a really full disk, and the processor, heat and battery measurements.

**Acceptance.** Show a redacted traffic trace with no movie or live call payloads on ngrok. Compare equivalent sessions with and without a large transfer. Demonstrate bounded queues and memory, recoverable network errors and no forgotten background processes. Verify that room B cannot use room A's permissions, private messages or partial-file grants.

## Phase 9

### Package a Windows application that can host in the background

**Output.** One Windows x64 setup executable, proposed name **UsFlix-Setup.exe**, installing a normal app with a tray icon. A single installer can contain multiple private runtime components.

**Built so far, not yet run on Windows (December 24, 2026).** The app window, the icon next to the clock, one running copy, personal files in the Windows user folder, bringing over an older folder, and one command that puts the app together. **Next:** the first test on a real PC, then the installer. The boxes below stay open until that test.

- The host's movie opens in the normal browser instead of the app window. Closing the window therefore never interrupts playback, a call or a camera, and no extra question is needed.
- If another program uses the usual ports, the app takes two free ones.
- **Pause downloads** withdraws the permission. Devices keep what they have and go on after it is turned on again.

### Approved Windows installer design

Use the [five-screen mockup and artwork map](design/installer-preview/INSTALLER-MOCKUP.md) as the visual reference. Open the [interactive offline preview](design/installer-preview/UsFlix-Setup.html) to review the flow. Apply this design to the actual installer, from the first setup screen through completion.

![Approved UsFlix setup welcome screen](design/installer-preview/01-welcome.png)

- [ ] Match the illustrated left panel, charcoal controls, rose action button, heart-and-play wordmark, typography and mint completion marks. Preserve the 53/47 layout at normal desktop sizes. Reflow at larger text sizes without hiding controls.
- [ ] Bundle the [original artwork](design/installer-preview/UsFlix-Installer-Artwork.png) offline. Follow the source rectangles and focal points in the artwork map. Show the sunset, invitation tickets, outdoor cinema and headphones in order. Return to the sunset on completion. Keep all captions, controls and progress indicators live and accessible. Exclude screenshot backgrounds, simulated timers and preview-only controls from the installer.
- [ ] Provide install options, a desktop shortcut choice, optional Windows startup and privacy details. Explain the link and PIN, downloads off by default, opt-in calls and ngrok's role. Setup must not request movie, camera, microphone or ngrok credentials.
- [ ] Rotate slides during installation with manual navigation and reduced-motion support. Drive the checklist, progress, details and cancellation from installer events. Show useful errors and recovery steps on failure. Never delay completion for a slide. Offer Open UsFlix only once installation succeeds.

### License acceptance and publisher identity

- [ ] Extend the approved welcome and completion screens with a small, legible **Created by Minarul Hoque** line in the controls panel. Keep the original artwork and slideshow intact. Use live text so it scales with Windows accessibility settings.
- [ ] Add a **Review license** step before writing app files. Show the personal-use summary, creator notice, versioned agreement, third-party notices and a way to save the text. Require an initially unchecked **I agree to the license terms** choice before Install becomes available. Allow Back and Decline. Declining exits without installing or starting the app.
- [ ] Store the accepted agreement version and time locally for the Windows user. Never send an acceptance record to a server. Reopen the review step when terms materially change. If an upgrade is declined, leave the previous working installation intact.
- [ ] Set Windows product name, author or publisher details, file version and legal copyright on the installer and UsFlix executables. Match the displayed signer to the actual certificate. Never show a verified-publisher badge on an unsigned build.
- [ ] Sign and timestamp official Windows builds, verify signatures with [Microsoft SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool), and publish SHA-256 checksums for the final signed artifacts alongside the official download. Keep signing keys out of the repository and installer. Signatures help identify official builds and detect changes. They cannot prevent copying or resale.

### Packaging and lifecycle

- [ ] Package the React build, local assets, pinned supported Node runtime, server dependencies, SQLite support, native ngrok dependency and Go/Pion helper. Use [Tauri sidecars](https://v2.tauri.app/develop/sidecar/) and a [Windows NSIS installer](https://v2.tauri.app/distribute/windows-installer/). Confirm runtime architecture, WebView2 availability and media support. Provide an offline prerequisite path so app setup does not require an extra network service.
- [ ] Store writable files under per-user application data. Keep installation binaries separate. Never bundle a developer's database, token, movies, media folders, logs or cached secrets. Verify the installer contents before release.
- [ ] Offer an explicit import from the old project. Back up the local database, migrate progress and draft records transactionally, re-protect an existing key if requested, verify the result and leave originals intact unless the owner chooses cleanup. Never import active room sessions.
- [ ] Use single-instance startup. Show the existing dashboard on a second launch. Start helpers without console windows, monitor their health and terminate owned helpers and listeners if the parent exits. No Windows administrator service required for normal hosting.
- [ ] Add tray commands for Open dashboard, participant and transfer counts, Copy guest link, Reveal PIN locally, Pause downloads, End room and Exit. Reveal secrets only after an intentional action. Explain close-to-tray the first time.
- [ ] Distinguish minimizing the host panel from leaving the room. If closing would interrupt the host's own playback or active camera, offer an explicit choice. In host-only mode stop local capture and playback while continuing authorized room services.
- [ ] Make startup with Windows opt-in and start idle. Offer an active-room sleep inhibitor and release it when hosting ends. Explain that shutdown, forced sleep and lost internet interrupt remote hosting.
- [ ] Test End room independently from Exit. End closes the public address and keeps the app available. Exit performs cleanup and stops owned processes. On crash, restart locally with no open room or active media.
- [ ] Produce dependency licenses, release checksums and a packaging inventory. Verify redistribution rights, signing and Windows reputation prompts. Label unsigned builds as internal tests. Keep updates manual in the initial design to avoid an extra external update service.

**Acceptance.** Install, launch, create, join, minimize, restore, end, relaunch, upgrade, roll back and uninstall on clean supported Windows systems without Node, npm, Go or Rust installed. Include standard user accounts, missing prerequisites, Unicode paths and occupied ports. Verify no terminal, orphan helper, open public tunnel or auto-started call remains. Preserve user movies and saved downloads on uninstall.

## Phase 10

### Verify the release on real devices and networks

1. **Regression.** Run the existing build and Node tests, then the browser suite with an authorized test clip. Both suites rebuild the same output, so schedule them sequentially. Fix timing-sensitive tests using observable events. Expand test helpers from two browsers to independent participant contexts.
2. **Physical devices.** Use at least one real Android phone and one real iPhone on separate networks, a Windows host and another desktop browser. Record OS, browser, WebView2 and app versions. Separate real-device findings from emulated viewport results.
3. **Real ngrok.** Use an authorized test host's own token. Confirm onboarding, first-visit notice, QR reopening, admission, reconnection, host-only controls, quota messaging and shutdown. Keep simulations for deterministic failures and CI.
4. **Full movie.** Run a 20-minute measured sync session followed by a full-length movie. Mix existing local files with progressive playback, a full download, a late arrival, seeking, call opt-in, chat, device rotation, screen locking and a network interruption.
5. **Second evening.** Restart the app, select the same file, confirm saved position, create fresh invitations, verify old access fails and check that the call stays disconnected. Repeat with a different movie.
6. **Release evidence.** Publish the supported device and codec table, observed direct-connect success by network type, measured room and camera limits, ngrok consumption, performance ranges, installer verification and unresolved issues. Update the user guide and troubleshooting steps at implementation time.

**Acceptance.** A new host completes setup without developer assistance. Two guests with different movie preparation paths join successfully. A participant who declines every call remains able to watch. A failed direct connection produces a useful fallback. Only advertise platforms and features supported by recorded results.

**Installer visual acceptance.** Compare the packaged installer against [all five approved screens](design/installer-preview/INSTALLER-MOCKUP.md) at 100%, 125%, 150% and 200% Windows scaling. Verify each illustration stays sharp and correctly framed with no visible seams or clipped text. Test offline artwork loading, keyboard focus, reduced motion, privacy and options dialogs, cancellation, failure, quick completion and a slow install. Record reference screenshots and any intentional deviations.

**Rights and attribution acceptance.** Capture the updated welcome, license review, completion and About screens. Compare the creator name and notice with the README, installed documents and Windows file properties. Test fresh acceptance, decline, unchanged and changed agreements during upgrades, and offline access to the exact accepted text. Verify every shipped component against the release notices. Confirm valid signatures and matching checksums on official downloads, and verify that a deliberately altered test copy fails verification. Keep unresolved ownership, attribution or redistribution issues on the release checklist until resolved.

## Release checklist

### Minimum test matrix

| Scenario | Required evidence |
|---|---|
| Admission and isolation | Host plus 2, 4 and up to 8 total viewers, full-room handling, lock and rotation, revoked access, device handoff, no admin leakage |
| Local playback | Matched file, wrong edition, no audio, invalid video, user gesture required, one viewer reloads, host PC acts purely as server |
| Network paths | Same LAN, different Wi-Fi networks, cellular, restrictive NAT or firewall, interrupted network and ngrok outage. Record which features work in each case. |
| Downloads | 2, 5 and 10 GB samples, parallel recipients, limited upload, pause, resume, cancel, revoke, storage exhaustion, unchanged final bytes |
| Progressive playback | Start before completion, index at either end, seek outside buffer, late join, stall policy, no repeat or jump at completion |
| Calls | Nobody joined, voice only, video subset, refusal, permission already granted, device interruption, manual rejoin, participant removal, no residual capture |
| Conversation | Duplicate retries, private gifts, photos and GIFs, recording a note, noisy chat during rapid seeks, no cross-room disclosure |
| Performance | 20-minute drift distribution, full movie, host upload and CPU, phone heat, several successive sessions, no unbounded queues |
| Windows lifecycle | Fresh install, old data import, second launch, tray, PC display off, sleep and wake, helper failure, upgrade, rollback and uninstall |
| Privacy and quota | No keys in diagnostics, no guest access to paths, no extra app services in strict mode, no movie or live call data on ngrok |
| Creator rights and distribution | Reviewed license and EULA, consistent Minarul Hoque credit, offline notices, tested consent and decline, verified signer and published checksums |

### Release decisions and fallbacks

| Finding | Action |
|---|---|
| Direct connectivity fails on common separate networks | Keep local-file synchronization usable. Report the measured limitation. Revisit opt-in discovery or relay infrastructure only with a product decision. |
| Progressive playback fails on a device that plays completed files | Offer Download first and local selection. Hide Download & Watch for that configuration. |
| Browser storage cannot safely hold the file | Offer supported explicit disk saving where available or use an existing copy. Never assemble a multi-gigabyte file in RAM. |
| Phone is too slow or host upload is saturated | Reduce concurrent downloads, video quality and visible cameras. Offer voice only. Report tested capacity. |
| ngrok is unavailable or over quota | Preserve local controls and saved state. Explain that remote coordination is unavailable. Do not switch to an unapproved provider. |
| ngrok distribution terms remain unresolved | Continue internal testing with authorized installations. Resolve own-account distribution before shipping the affected package. |
| Unexpected capture, unauthorized media access, data loss or cross-room disclosure | Block release until fixed and regression-tested. |
| Upgrade fails | Stop the new helpers, restore the compatible previous app and database backup, retain user files and require a fresh room. |

### Decisions to settle with evidence

- Which Windows versions and CPU architectures pass clean install, media playback and background hosting?
- Which phone and codec combinations support true progressive playback, persistent partial downloads and automatic preparation?
- How many simultaneous viewers, downloaders and cameras are sustainable on a representative host? Publish three separate limits.
- Is strict ngrok-only connectivity sufficient for the intended households? Any STUN or TURN service, including a self-hosted one outside the PC, changes the default network model.
- Can the ngrok SDK be redistributed for hosts using independent accounts under the proposed arrangement?

### Later options

Screen sharing, additional desktop platforms, optional transcoding, more codecs, guest-assisted distribution and an opt-in relay setup can be evaluated after the core release. None is a dependency for the planned local-file watch experience. Croc is excluded.

**First implementation milestone when work is authorized.** Complete the phase 1 evidence table with a Windows host, Android Chrome and iPhone Safari. Use it to choose the supported connection and playback paths before committing to a public release.
