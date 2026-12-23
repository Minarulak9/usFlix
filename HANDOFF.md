# UsFlix · Where to continue

**The software for all five phases was built by December 23, 2026.** It works in two desktop Chrome sessions, and automated tests rehearse two dates with a restart between them. **Nothing has been verified on a real iPhone or Android phone yet, and no phone has joined through a real Cloudflare address since the Phase 5 changes.** Phase 5 is finished only after one full movie night on both phones.

## Start and verify

The dashboard is [127.0.0.1:4170](http://127.0.0.1:4170). Double-click **Start UsFlix.cmd**, or use the commands below. After pulling new code, build first. See [setup and usage](README.md).

```powershell
npm.cmd test
# Browser tests, with a small local H.264/AAC clip longer than 40 seconds
$env:USFLIX_MOVIE = 'C:\path\to\test.mp4'
npm.cmd run test:phones
npm.cmd start
```

Do not run the two test commands at the same time. Both rebuild `dist/`.

## Real phone test

Use identical fully downloaded MP4 files, Android Chrome and iPhone Safari on separate networks. Record the iOS version and any exact error.

- [ ] **Playback on iPhone.** Choose a file from Files, check picture and sound, play, pause, seek, lock the screen, take a call, reload, reselect and resume. Windows WebKit rejected local MP4 files even outside UsFlix, which says nothing about iPhone.
- [ ] **Keyboard on iPhone.** Open chat in portrait and landscape and type during the movie. The composer should sit above the keyboard with the movie still visible and playing. Desktop tests only simulate a smaller screen.
- [ ] **Voice notes.** Record and listen both ways during the movie. Safari may interrupt the movie sound. One early Phase 2 run stalled while preparing a note. Watch for it.
- [ ] **Double-tap heart.** It should not zoom, seek or show the timeline under the second tap.
- [ ] **GIFs.** Send several real GIFs during a 1080p movie and watch for stutter or heating.
- [ ] **Surprises.** Schedule one of each kind from Android and watch them arrive on the iPhone. Check whether the Android photo picker pauses the movie, and that HEIC photos either work or show a clear error.
- [ ] **Sync.** Complete the 20-minute sync target and one full movie. Both remain unverified.

## Desktop checks, December 23, 2026

Two Chrome sessions on one PC, with simulated network delay and a guest clock that was 90 seconds wrong. This does not replace the phone test.

- **20-minute sync:** 4,801 samples, 100% under the 200 ms target. Median 30 ms, 95% within 34 ms, worst 44 ms, no stalls. Pushing one player 0.4 s off on purpose was detected and corrected, so the measurement can see a real gap. Repeat with `node tests/sync-check.mjs <movie longer than 20 minutes>` after a build.
- **Slow connection:** quick skips used to be lost on a slow phone. `Player.skip()` now adds them into one jump. `tests/weak.spec.mjs` covers this, rapid commands from both sides, a two-second gap and a dropped connection.
- **Unsupported sound or picture:** the browser stays silent about it, so the sound check now warns. Tested with real AC-3 and MPEG-4 Part 2 files. Safari reports tracks differently, so check this on the iPhone.
- **Large text:** at 150% on a 360-pixel-wide screen, every checked button stayed reachable.

## How conversation works

- `server/chat.ts` keeps messages in memory, separate from the movie clock. Message IDs combine the sender role with an ID made on the phone, so retries post once. A new `epoch` marks a cleared conversation.
- `server/gifs.ts` checks `media/gifs/` and gives phones content hashes instead of file names. `USFLIX_GIFS` points tests at another folder.
- `client/conversation.ts` holds the unsent messages and sends them one at a time. `client/Chat.tsx` is the drawer. `client/Reactions.tsx` limits and removes the floating items.
- Chat and reactions have their own rate limits, so they cannot block pause or seek.
- Opening chat changes only CSS around the video in `client/chat.css`. Never move the `<video>` element in the React tree.
- One tap on the movie waits 300 ms before showing controls so the second tap of a heart cannot land on the timeline.

## How surprises work

- `server/surprises.ts` holds everything the guest must not know. Plans go only to the host's own socket as `surprises`. Never add them to `State` or broadcast them.
- Host changes use HTTP routes that answer guests with the same 404 whether or not a surprise exists. A photo opens for the guest only at its release.
- `advance()` releases by shared movie position and `jump()` skips on a forward seek. In `server/main.ts` the release always runs before a command moves the position.
- `pump()` sends one gift at a time and counts it only after the guest's phone confirms. Retries keep the delivery ID. Sending again creates a new one.
- Photo cleanup deletes only files recorded in the `photos` table. `USFLIX_SURPRISES` points tests at another folder. Always set it when using another database.
- `client/Surprises.tsx` is the host editor. `client/Gifts.tsx` is both the guest's reveal and the host's preview.

## How a session starts and ends

- `Start UsFlix.cmd` runs `tools/launch.mjs`, which checks Node, looks for a running copy, installs or builds only when files changed, then starts the server.
- `server/main.ts` claims both ports before it opens any saved data. Opening surprises returns scheduled ones to drafts, so a second copy must never get that far.
- `endRoom()` is the only full cleanup. A failed tunnel keeps the title and link. Both save the position.
- On December 23, 2026 Cloudflare accepted four real tunnels in a row but published none of their addresses, over QUIC and HTTP/2, so phones saw "site can't be reached". `server/reach.ts` now asks public resolvers over HTTPS and then fetches `/api/up` through Cloudflare before the dashboard shows anything. [Others report](https://github.com/cloudflare/cloudflared/issues/1838) the same since mid-December, with addresses appearing minutes late, so one tunnel gets 6 minutes before a second is tried. **It correctly refused real dead addresses, but has not yet seen a working one.**
- It never uses this PC's own lookup, which would remember a "not found" answer. If the resolvers are blocked, the link is shown with a warning.
- `/room` reads the address and links without a pause in between. A pause once paired a new address with cancelled links.
- On Windows, cloudflared stops with the server, even after a crash. The rehearsal test checks this with a stand-in process.
- Phones receive a `closed` reason before a planned disconnect. After a restart they ask `/api/me` and stop retrying when their seat is gone.
- `USFLIX_RESOLVER`, `USFLIX_EDGE` and `USFLIX_PATIENCE` point the address check at a stand-in. `USFLIX_TUNNEL` replaces cloudflared with a script in tests. `USFLIX_OPEN=0` keeps the browser closed.

## The real movie night

1. Finish the phone checklist above with a short clip.
2. Watch one full movie from **Start UsFlix.cmd** to **Close UsFlix**. Note any stall, drift, heat or battery problem and the movie time.
3. Start a second evening. Check for old messages, links or opened surprises, and that **Continue together** offers the right moment.
4. Then decide whether a changing address is a nuisance. A fixed one needs a domain with a named Cloudflare tunnel, or an ngrok account.

Do not commit personal media, databases, invitations or tunnel binaries. No subtitles or live calls are planned.
