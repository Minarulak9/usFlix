# UsFlix · Where to continue

**Paused after Phase 2 on December 23, 2026.** The working application is on `main` at [305188e](https://github.com/Minarulak9/usFlix/commit/305188e5cbce666d6431d0bdad162e83dad9a4fd). The next development task is **Phase 3, starting with real-time text chat**. Actual iPhone Safari playback is still unverified.

## Next session

Open the folder containing this file. You can give Codex this prompt.

> Read HANDOFF.md and sections 8 and 11 of PROJECT-PLAN.md. Continue Phase 3 from the existing two-phone player. Build and test text chat first, then emoji reactions, custom GIFs and quiet mode. Keep the same video element mounted and preserve synchronized playback and voice notes. Report the real iPhone test separately.

## Start and verify

Both test servers and the temporary public tunnel were stopped at handoff. Old invitations no longer work. Port 4180 was only used to test two versions side by side. The normal dashboard is [127.0.0.1:4170](http://127.0.0.1:4170).

1. On this PC, double-click **Start UsFlix.cmd** for the existing build. For development, use the commands below instead. A fresh clone needs Node.js 24 LTS and `npm.cmd ci` first. See [setup and usage](README.md) for the optional tunnel client.
2. To test locally, open the host link in a normal browser and the guest link in a private window. For two phones, choose **Connect phones** first, then scan the host QR and send the new guest invitation privately.
3. Use identical downloaded MP4 files on both phones. Select a file, check picture and sound, confirm readiness and start the countdown from Android. Use **End room** when finished.

```powershell
git status --short --branch
npm.cmd test
# Optional browser test with a small local H.264/AAC clip longer than 40 seconds
$env:USFLIX_MOVIE = 'C:\path\to\test.mp4'
npm.cmd run test:phones
npm.cmd start
```

## What works and what needs checking

- **Implemented.** Private host and guest invitations, local file comparison, sound preview, shared clock, play, pause, seek, break, landscape view, touch lock, local mute, voice notes, reconnection and SQLite resume. The PC dashboard accepts an optional title and external download link.
- **Passed.** All seven server and persistence tests passed. The two-session Chrome test passed on rerun, including recording in both directions, rotation, recovery, file reselection and resuming in a new room. One earlier run stalled while preparing a voice note. Watch for recurrence on real devices.
- **Open device test.** Windows WebKit played an MP4 over HTTP but rejected the same local file even outside UsFlix. The optional WebKit test verified recovery from the error and skipped playback. This does not establish iPhone behavior. Test Safari on a real iPhone with a fully downloaded file from Files, Android Chrome on another network, and sound in both directions. Check screen rotation, a phone interruption, reconnect, reselect after refresh and resume. Record the iOS version and any exact error. The 20-minute sync target and full movie session remain unverified.

## Phase 3 build order

1. **Text chat.** Add typed messages in `shared/room.ts` and authenticated Socket.IO handlers in `server/main.ts`. Derive sender identity on the server. Bound message length and recent room history, acknowledge delivery, suppress duplicate retries and clear messages when the room ends or a seat changes. Keep chat out of playback state updates.
2. **Phone interface.** Add a chat drawer to `client/Cinema.tsx` and controls in `client/Screen.tsx`. Reuse `client/Voice.tsx`. Preserve the local video and `client/player.ts` clock while the keyboard opens, the phone rotates or messages arrive. Follow the [approved mobile design](design/UsFlix-Mobile.png) and [current player](design/phase-2/cinema.png).
3. **Reactions.** Add quick emoji and double-tap hearts without accidental seeks. Load personal GIFs from `media/gifs/`, validate them, preload favorites only and send asset IDs. Cap simultaneous animations. Quiet mode should hide overlays while keeping chat accessible. Respect reduced motion.
4. **Acceptance.** Extend `tests/playback.spec.mjs` and server tests for two-way messages, reconnect without duplicates, microphone denial, quiet mode, GIF loading, cleanup and uninterrupted playback. Keep the existing suite passing. Update the README and commit the verified changes.

Keep movie transfer separate from UsFlix. Do not commit personal media, local databases, temporary invitations or tunnel binaries. No subtitles or live calls are planned. The private surprise editor is Phase 4. See the [full plan](PROJECT-PLAN.md) for the remaining milestones.
