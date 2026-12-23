# UsFlix · Where to continue

**The software for all five phases was built by December 23, 2026.** It works in two desktop Chrome sessions, and automated tests rehearse two dates with a restart between them. **Nothing has been verified on a real iPhone or Android phone yet, and the ngrok connection has only run against a stand-in.** Phase 5 is finished only after one full movie night on both phones.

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
- [ ] **Voice messages.** Hold to talk both ways during the movie, then tap to listen. The movie should pause for both and continue by itself. Safari may interrupt the movie sound while the microphone is open.
- [ ] **Cinema view.** One tap should fill the screen sideways on Android. On iPhone the page turns itself, with the phone's rotation lock on and off.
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
- `Seek` in `client/Screen.tsx` replaces the browser's slider, whose late events once froze the bar and clock after a drag. In turned cinema view it measures down the screen.
- `client/Photo.tsx` moves the picture itself from its small place to full size, inside a dialog, so nothing behind it is redrawn. Chat photos live in `server/chat.ts`, apart from the secret ones in `server/surprises.ts`.
- `client/Voice.tsx` owns one audio element. Listening sends the `listen` command, and the movie continues only if nobody changed playback meanwhile.
- `endRoom()` is the only full cleanup. A failed connection keeps the title and download link. Both save the position.
- `server/address.ts` opens the ngrok address inside the server process, using the official `@ngrok/ngrok` package. It fetches `/api/up` through the public address before the dashboard shows any link. Temporary Cloudflare addresses were used first, but on December 23, 2026 none became reachable.
- The key is in `data/ngrok.key`. Never log it, return it from `/room` or put it in a test.
- ngrok may show a one-time notice page, which could drop the part of a link after `#`. The app then asks the viewer to tap the link again.
- `/room` reads the address and links without a pause in between. A pause once paired a new address with cancelled links.
- The address closes with the server, because ngrok runs inside it.
- Phones receive a `closed` reason before a planned disconnect. After a restart they ask `/api/me` and stop retrying when their seat is gone.
- `USFLIX_NGROK` replaces ngrok with a stand-in module in tests, and `USFLIX_KEY_FILE` points them at another key. `USFLIX_OPEN=0` keeps the browser closed.

## The real movie night

1. Finish the phone checklist above with a short clip.
2. Watch one full movie from **Start UsFlix.cmd** to **End movie night**. Note any stall, drift, heat or battery problem and the movie time.
3. Start a second evening. Check for old messages, links or opened surprises, and that **Continue together** offers the right moment.
4. Check the data used that evening on the ngrok dashboard. The free plan allows 1 GB a month.

Do not commit personal media, databases, links or the ngrok key. No subtitles or live calls are planned.
