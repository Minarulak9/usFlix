# UsFlix · Where to continue

**Phases 2 to 8 of UsFlix 2.0 are built on the `desktop-version` branch** (December 24, 2026): group rooms, the host dashboard, synchronized playback for up to eight people, downloads from the host, optional calls, and protection against overload and failures. See the [implementation plan](USFLIX-2-IMPLEMENTATION-PLAN.md) for what is ticked and why. Everything was checked on one PC. **The new rooms have not yet run on a real phone, over a real ngrok address or on an iPhone.**

## Start and verify

The dashboard is [127.0.0.1:4170](http://127.0.0.1:4170). Double-click **Start UsFlix.cmd**, or use the commands below. After pulling new code, build first. See [setup and usage](README.md).

```powershell
npm.cmd test
# Browser tests, with a local H.264/AAC clip of about one minute
$env:USFLIX_MOVIE = 'C:\path\to\test.mp4'
npm.cmd run test:phones
# How close a group stays: viewers, then seconds
node tests/group-sync.mjs C:\path\to\test.mp4 8 30
```

Do not run two of these at the same time. They rebuild `dist/` or need the whole processor.

## How rooms work

- `shared/room.ts` and `shared/desk.ts` are the contracts. Both pages and the server use the same helpers, such as `fits`, `watching` and `position`. Raise `PROTOCOL` when old pages would misunderstand the server.
- There are two listeners. The public one (4171) goes through ngrok. The dashboard (4170) answers only on this PC. **Never register the movie file, the picker or a `/room` route on the public one.**
- `server/access.ts` decides who gets in: invitation, PIN, throttling, locks, approval and single-use codes for the host's own devices. The last address in `x-forwarded-for` is the one ngrok added. Everything before it is only a claim.
- `server/timeline.ts` holds the people and the clock. Every command names the clock revision and film version it was meant for, so an old one is refused with a fresh snapshot.
- A device that stops by itself reports `away` or `stall`. It never sends a pause. The room decides what follows.
- `server/film.ts` opens the movie read-only, describes it and answers byte ranges. `server/native.ts` runs the Go helper for the Windows file window and key protection. Tests set `USFLIX_PICK` to a file that contains the path to choose.
- `server/online.ts` owns the ngrok connection. It checks the address from outside before the dashboard shows a link.
- `shared/catchup.ts` decides when a device changes its speed or jumps. Both cost something on phones, so never correct on a single look, and never without a rest after a jump. The first version did, and slow phones jumped again and again. `node tests/stutter-check.mjs <movie> slow` and `iphone` imitate such phones. **Real phones have not confirmed the new version yet.**
- `lateness()` in `client/player.ts` notices a device that is too slow for the movie. The dashboard names it. `node tests/frames-check.mjs <movie> 6` compares the room page with the bare movie on a slowed processor: both must show the same number of pictures.
- `desk/Steps.tsx` knows the next step of the evening and shows the ngrok setup alone on a new PC. Only one enabled button may have the main look.
- `client/source.ts` gives the player one interface for a local file and the PC's own movie. A download is the third.
- `desk/` asks for `/room` every second and keeps no state of its own about the room.

## How downloads and calls work

- `server/helper.ts` runs one Go helper while a download or call needs it. `helper/internal/peer` holds the connections. The room server passes only the two connection descriptions, through `/api/movie/connect` and `/api/call/connect`.
- `server/share.ts` owns the permission, the queue and the upload limit. The permission belongs to one movie. `useFilm` and `endRoom` always withdraw it.
- `client/download/worker.ts` checks and stores 1 MiB chunks in the order they arrive. `movie.map` remembers what is stored. It is written only after the movie data, so a crash never makes it promise too much.
- `client/download/progressive.ts` builds playable segments from stored chunks. It is used only after **Watch while it downloads**, and then the movie keeps this source until its end. Only **Save a copy** changes to the finished file. Everybody else gets the finished file, opened by `finish()` in `download.ts`.
- `server/call.ts` holds who is in the call, in memory. `helper/internal/peer/call.go` forwards sound and pictures without decoding them. Each browser offers seven lanes from the start, so people come and go without a new negotiation. Every lane needs its own name, or Chrome closes the connection.
- Nothing except the **Call** and **Join call** buttons may create a `Call`. `tests/call.spec.mjs` proves that no device and no connection is opened before that.
- The tests for both need `dist/bin/usflix-helper.exe` and the sample movies in `data/lab/fixtures`. Without them they are skipped.

## How the room is protected

- `server/traffic.ts` estimates the monthly ngrok use from the bytes on each connection, in both directions. It is saved in the local database and shown under **Settings**. `node tests/ngrok-use.mjs` measures what each part of an evening costs.
- `server/assets.ts` sends the guest pages compressed. Only files under `/assets/` may be cached, because their names change with their content. Everything private stays `no-store`.
- `Pace` and `Allowance` in `server/access.ts` limit each address and each person. They count only what comes through ngrok.
- `wake()` in `server/main.ts` notices that the PC slept. Call it before anything that reads the movie position on a timer.
- Write to the database through `attempt()` in `server/history.ts` whenever nobody is waiting for the answer. An error in a timer would otherwise end the room.
- `server/diagnostics.ts` records only the fixed words of `Happening`. Never add a name, path, link or message to the report. `tests/protect.test.mjs` searches it for them.
- `server/setup.ts` ignores the test settings that replace programs when `installed.json` lies next to `package.json`. The installer of phase 9 has to add that file.
- The pages use `design/UsFlix-Player.webp`, made from the original PNG.

## How the Windows app works

- `app/` is a small Tauri program: the window, the icon next to the clock and nothing about rooms. It starts the bundled Node with the server and ends it again. `npm run app` puts everything together in `dist/app/UsFlix`.
- The app and the server speak through the pipes between them, one JSON object per line. `server/owner.ts` and `app/src/server.rs` are the two sides. The page in the window has no access to Tauri.
- `USFLIX_OWNER=1` turns this on. The server then ends as soon as its input closes. On Windows a job object also ends the server and the helper when the app crashes (`app/src/pc.rs`).
- Everything the server starts ends with it. That is why the app opens the browser and the GIF folder, not the server.
- Personal files are in `%LOCALAPPDATA%\UsFlix`. `last-problem.txt` there holds the last crash of the server. Nothing is written next to the program.
- `server/bring.ts` copies an older folder's database first and reads only the copy. Places, plans and photos go in together or not at all. A backup of the state before is kept in `backups`.
- The ngrok part needs `vcruntime140.dll`. `npm run app` puts it next to that part, so nobody has to install the Visual C++ files.
- The movie for the host plays in the normal browser, because that path is tested and closing the dashboard then cannot interrupt it.
- After a server crash the app starts it once more, always without an open room. If it crashes within 20 seconds, the app explains and closes.

## The call, reactions and letters

- **Full screen call** pauses the movie for the whole room when this person may control it. Otherwise the movie goes on and the call says so. Making the call small again does not start the movie. When somebody presses Play, the large call becomes small by itself.
- `client/morph.ts` moves the call with the browser's view transitions. Browsers without them switch at once.
- In cinema view the call can be dragged (`client/call/useDrag.ts`). It stays inside the picture and is not remembered after leaving the page.
- **Hide my view** works only on this screen. The others still see the camera.
- One reaction is one message and shows six emojis. Holding sends two messages each second, below the server's limit of 20 in five seconds.
- Letters use the Caveat font (OFL-1.1). It is loaded only when a letter opens, 51 kB, once for each device. Letters in other scripts, such as Bengali, use the font of the device.

## The setup program

- `npm run setup`, after `npm run app`, makes `dist/app/UsFlix-<version>-Setup.exe` and its checksum. It needs NSIS (`makensis`), a C compiler for 32-bit Windows programs and a browser for drawing the pictures. `USFLIX_NSIS`, `USFLIX_CC` and `USFLIX_BROWSER` name others. `--fast` skips compression, for trying things.
- `installer/setup.nsi` holds the pages and the copying. `installer/draw.mjs` draws buttons, icons and artwork for display scaling from 100 to 200%. `installer/pictures.c` is a small plugin for the moving pictures, the percentage and a Cancel button that works during copying.
- A new version goes into `next` first. Then the old parts move to `previous` and the new ones take their place. When anything fails, everything moves back. An interrupted setup is repaired by the next one.
- Setup never ends a running UsFlix. It asks the person to exit it.
- `LICENSE.txt` says "License terms, version 1". Raise that number only when the terms really change, because everybody is then asked again. The accepted version and time are under `HKCU\Software\UsFlix` and never leave the PC.
- "Start with Windows" in setup writes the same registry entry as the menu in the app. Keep both the same.
- `/S` installs without a window. It needs `/AGREE` when the terms were not accepted before. Exit code 3 means they were not, 4 means UsFlix is open.
- Uninstalling keeps the saved data unless the person ticks the box. It removes only what setup created.
- It installs and runs on one real Windows PC. Tried only with Wine: install, cancel, update, a blocked update, an interrupted setup, uninstall, 100 and 150% scaling. The setup is not signed, so Windows shows an "unknown publisher" warning.

## License texts

- `LICENSE.txt` holds the terms for UsFlix. A lawyer has not read it.
- `tools/notices.mjs` writes `THIRD-PARTY-NOTICES.txt` for each build, from the parts themselves. The build stops when a part has no text. `tools/licenses/` holds the few texts that do not come with their part.
- The ngrok program file contains more Rust parts, which ngrok does not list. Whether ngrok allows public distribution with hosts' own accounts is still open. The question to send is in `lab/RESULTS.md`.

## First test of the Windows app

- [ ] `UsFlix.exe` opens the dashboard without a console window. Choosing a movie shows the Windows file window in front.
- [ ] Closing the window explains the icon once. Clicking the icon brings the window back. Starting `UsFlix.exe` again does too.
- [ ] **Watch on this PC** opens the browser. It stays open after **Exit**.
- [ ] With an open room: copy the link, show the PIN, pause downloads and end the room from the icon.
- [ ] After **Exit**, and after ending `UsFlix.exe` in the Task Manager, no `node.exe` or `usflix-helper.exe` is left.
- [ ] The PC does not sleep with an open room, and sleeps again afterwards.
- [ ] **Start with Windows** starts it without a window.
- [ ] **Settings → From an older UsFlix** brings places, surprises, GIFs and the key.

## Real phone test

Start with one guest phone and the dashboard. Use identical fully downloaded MP4 files, Android Chrome and iPhone Safari on separate networks. Record the iOS version and any exact error.

- [ ] **Playback on iPhone.** Choose a file from Files, check picture and sound, play, pause, seek, lock the screen, take a call, reload, reselect and resume. Windows WebKit rejected local MP4 files even outside UsFlix, which says nothing about iPhone.
- [ ] **Keyboard on iPhone.** Open chat in portrait and landscape and type during the movie. The composer should sit above the keyboard with the movie still visible and playing. Desktop tests only simulate a smaller screen.
- [ ] **Voice messages.** Hold to talk both ways during the movie, then tap to listen. The movie should pause for both and continue by itself. Safari may interrupt the movie sound while the microphone is open.
- [ ] **Cinema view.** One tap should fill the screen sideways on Android. On iPhone the page turns itself, with the phone's rotation lock on and off.
- [ ] **Double-tap heart.** It should not zoom, seek or show the timeline under the second tap.
- [ ] **GIFs.** Send several real GIFs during a 1080p movie and watch for stutter or heating.
- [ ] **Surprises.** Schedule one of each kind from Android and watch them arrive on the iPhone. Check whether the Android photo picker pauses the movie, and that HEIC photos either work or show a clear error.
- [ ] **Downloads.** Download on Android and iPhone, on the same Wi-Fi and on another network. Watch during the download, skip ahead, lock the screen, reload and go on. Try a movie of several gigabytes.
- [ ] **Calls.** Talk during the movie with and without headphones. Listen for an echo of the movie. Try a Bluetooth headset, refusing the microphone, switching cameras and an ordinary phone call in between. Safari may pause the movie when the microphone opens.
- [ ] **Sync.** Complete the 20-minute sync target and one full movie. Both remain unverified.

## Desktop checks of version 1, December 23, 2026

Two Chrome sessions on one PC, with simulated network delay and a guest clock that was 90 seconds wrong. This does not replace the phone test.

- **20-minute sync:** 4,801 samples, 100% under the 200 ms target. Median 30 ms, 95% within 34 ms, worst 44 ms, no stalls. Pushing one player 0.4 s off on purpose was detected and corrected, so the measurement can see a real gap. Repeat for two viewers with `node tests/sync-check.mjs <movie longer than 20 minutes>` after a build.
- **Slow connection:** quick skips used to be lost on a slow phone. `Player.skip()` now adds them into one jump. `tests/weak.spec.mjs` covers this, rapid commands from both sides, a two-second gap and a dropped connection.
- **Unsupported sound or picture:** the browser stays silent about it, so the sound check now warns. Tested with real AC-3 and MPEG-4 Part 2 files. Safari reports tracks differently, so check this on the iPhone.
- **Large text:** at 150% on a 360-pixel-wide screen, every checked button stayed reachable.

## How conversation works

- `server/chat.ts` keeps messages in memory, separate from the movie clock. Message IDs combine the sender's ID with an ID made on the device, so retries post once. A new `epoch` marks a cleared conversation.
- `server/gifs.ts` checks `media/gifs/` and gives phones content hashes instead of file names. `USFLIX_GIFS` points tests at another folder.
- `server/extras.ts` counts the photos, GIFs and voice messages that go through ngrok and stops new ones at 200 MB for each room. Text, reactions and playback never depend on it.
- `client/conversation.ts` holds the unsent messages and sends them one at a time. `client/Chat.tsx` is the drawer. `client/Reactions.tsx` limits and removes the floating items.
- Chat and reactions have their own rate limits, so they cannot block pause or seek.
- Opening chat changes only CSS around the video in `client/chat.css`. Never move the `<video>` element in the React tree.
- One tap on the movie waits 300 ms before showing controls so the second tap of a heart cannot land on the timeline.

## How surprises work

- `server/surprises.ts` holds everything the guest must not know. The recipients are fixed when the host schedules a gift. Every person has their own delivery, retry and photo access, and never sees who else received it. Plans go only to the host's own sockets as `surprises`. Never add them to `State` or broadcast them.
- Host changes use HTTP routes that answer guests with the same 404 whether or not a surprise exists. A photo opens only for the chosen guest, and only at its release.
- `advance()` releases by shared movie position and `jump()` skips on a forward seek. In `server/main.ts` the release always runs before a command moves the position.
- `pump()` works per guest: one gift at a time, counted only after that guest's device confirms. Somebody offline never delays the others. When a guest leaves, unsent gifts only for them, and unsent ones without a name, return to drafts. Retries keep the delivery ID. Sending again creates a new one.
- Photo cleanup deletes only files recorded in the `photos` table. `USFLIX_SURPRISES` points tests at another folder. Always set it when using another database.
- `client/Surprises.tsx` is the host editor. `client/Gifts.tsx` is both the guest's reveal and the host's preview.

## How a session starts and ends

- `Start UsFlix.cmd` runs `tools/launch.mjs`, which checks Node, looks for a running copy, installs or builds only when files changed, then starts the server.
- `server/main.ts` claims both ports before it opens any saved data. Opening surprises returns scheduled ones to drafts, so a second copy must never get that far.
- `Seek` in `client/Screen.tsx` replaces the browser's slider, whose late events once froze the bar and clock after a drag. In turned cinema view it measures down the screen.
- `client/Voice.tsx` owns one audio element. In a room of two, listening pauses the movie and continues it only if nobody changed playback meanwhile. In a bigger room it only lowers the listener's movie, or mutes it on iPhones, which do not let a page change the volume.
- Ending the room is the only full cleanup. A failed connection keeps the movie, the people and the invitation.
- The key is in `data/ngrok.key`, protected for this Windows user. Never log it, return it from `/room` or put it in a test.
- ngrok may show a one-time notice page, which can drop the part of a link after `#`. The app then asks the viewer to open the invitation again.
- Devices receive a `closed` reason before a planned disconnect. After a restart they ask `/api/me` and stop retrying when their place is gone.
- `USFLIX_NGROK` replaces ngrok with a stand-in module in tests, and `USFLIX_KEY_FILE` points them at another key. `USFLIX_OPEN=0` keeps the browser closed.

## The real movie night

1. Finish the phone checklist above with a short clip.
2. Watch one full movie from **Start UsFlix.cmd** to **End the room**. Note any stall, drift, heat or battery problem and the movie time.
3. Start a second evening. Check for old messages, links, PINs or opened surprises, and that **Continue together** offers the right moment.
4. Compare the data used that evening on the ngrok dashboard with **Settings → ngrok data this month**. The free plan allows 1 GB a month.
5. Let the PC sleep for a minute during a movie, then wake it. The movie should wait where it stopped.

Do not commit personal media, databases, links or the ngrok key.
