# UsFlix · Where to continue

**Phase 3 built on December 23, 2026.** Text chat, reactions, personal GIFs and quiet mode work in two desktop Chrome sessions. **Nothing has been verified on a real iPhone or Android phone yet.** Do the device test below before starting Phase 4.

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
- [ ] **Sync.** Complete the 20-minute sync target and one full movie. Both remain unverified.

## How conversation works

- `server/chat.ts` keeps messages in memory, separate from the movie clock. Message IDs combine the sender role with an ID made on the phone, so retries post once. A new `epoch` marks a cleared conversation.
- `server/gifs.ts` checks `media/gifs/` and gives phones content hashes instead of file names. `USFLIX_GIFS` points tests at another folder.
- `client/conversation.ts` holds the unsent messages and sends them one at a time. `client/Chat.tsx` is the drawer. `client/Reactions.tsx` limits and removes the floating items.
- Chat and reactions have their own rate limits, so they cannot block pause or seek.
- Opening chat changes only CSS around the video in `client/chat.css`. Never move the `<video>` element in the React tree.
- One tap on the movie waits 300 ms before showing controls so the second tap of a heart cannot land on the timeline.

## Phase 4 · Surprises

Follow section 9 of the [plan](PROJECT-PLAN.md) and the third screen of the [mobile design](design/UsFlix-Mobile.png).

1. **Server first.** Store host drafts in SQLite and photos in `media/surprises/`. Reject every surprise request from the guest seat, and send content only at the reveal.
2. **Trigger from the shared movie position.** Fire once, hold while paused or while a phone is offline, do not repeat on rewind, and skip events crossed by a forward seek.
3. **Host editor.** Preview, send now, schedule, edit and cancel hearts, a letter and a photo.
4. **Guest reveal.** Dismissible, still under reduced motion, and a discreet pending sign in quiet mode.

Do not commit personal media, databases, invitations or tunnel binaries. No subtitles or live calls are planned.
