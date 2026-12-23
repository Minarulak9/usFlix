# UsFlix · Where to continue

**Phases 3 and 4 built on December 23, 2026.** Chat, reactions, GIFs, quiet mode and secret surprises work in two desktop Chrome sessions. **Nothing has been verified on a real iPhone or Android phone yet.** Do the device test below before Phase 5.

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

## Phase 5 · Make it repeatable

Follow section 11 of the [plan](PROJECT-PLAN.md) after the phone test. Rehearse one full movie from launch to **End room**, then a second date with no stale messages or invitations. Fix what the rehearsal shows, improve error messages, and decide whether a stable address is worth it.

Do not commit personal media, databases, invitations or tunnel binaries. No subtitles or live calls are planned.
