# UsFlix

A private movie room for two phones, designed for Android Chrome and iPhone Safari.

**Just want to watch?** [Read the easy guide](GUIDE.md).

**Returning to development?** [Read the handoff](HANDOFF.md).

**Phase 5 · Repeatable movie nights.** The waiting room checks both copies, plays a local preview and waits for each viewer to confirm sound. The two phones share the movie clock, playback controls, breaks and a saved position. Text chat, voice notes, floating reactions, personal GIFs and a quiet mode work alongside the movie. The host can prepare secret hearts, letters and photos and time them to the film. Testing on a real iPhone is still pending.

## Try a movie night

1. Save an identical movie file on both phones first. For the first test use a short H.264 MP4 with AAC audio. On iPhone, choose a downloaded copy in Files. You can transfer the file separately with any service you prefer.
2. On Windows, double-click **Start UsFlix.cmd**. Leave the window open. The dashboard opens at [127.0.0.1:4170](http://127.0.0.1:4170). The launcher installs and prepares updates by itself when needed. Starting it twice only opens the dashboard again.
3. The first time, follow **Set up once** to save your free [ngrok](https://ngrok.com) key. Then choose **Start movie night**. This opens your public address and starts a fresh room. UsFlix tests the address from the internet before it shows any link. Under **More options** you can set a shared title and an HTTPS download link for both phones.
4. Scan the QR code with the Android phone and open it in Chrome. Choose **Copy partner’s link** and send it privately to the iPhone. Open it directly in Safari. The two links have different permissions. ngrok’s free plan may show a notice page first. Tap **Visit Site** once.
5. On each phone tap **Join room**. If necessary, use **Get movie** to download from the external provider and return to the room. Tap **Choose local file**, then **Check picture & sound**. Watch the five-second local preview. Tap **I’m ready** only after confirming picture and sound. Once both are ready, the host can start the three-second countdown.
6. Hold the microphone to record a voice message and let go to send it. Slide away to cancel. The first time, allow the microphone and then hold again. A new message appears over the movie. Tapping it pauses the movie on both phones, plays the message, then continues the movie.
7. Choose **End movie night** on the PC to save progress, close the address, clear the title, download link, messages and temporary clips, cancel the links and close UsFlix. **More options** can end the room and keep UsFlix open. Closing the server window also saves your place and closes the address.

### Watching together

- Choose **Cinema view** or turn the phone sideways during the film. Android Chrome fills the screen and turns it. iPhone Safari does not allow that, so UsFlix turns its own page sideways and Safari’s bars may stay visible. Turning the phone upright again leaves cinema view. Tap the movie to show or hide controls. Supported browsers request a screen wake lock while playing.
- Play, pause, ten-second skips, dragging the timeline and **Break** affect both phones. **Mute** and **Lock controls** apply only to your phone. Tap **Unlock** to restore controls. The connection indicator measures a round trip to the room server, not the difference between video frames.
- After a connection loss or interruption, wait for both phones to reconnect, then press play if the room paused. Reloading a browser requires reselecting the movie and confirming playback again.
- For a new session select matching copies, confirm both previews and choose **Continue together** or **Start from beginning** on the host phone. Completed movies and the first second of a film have no saved position.

**Test on this PC.** Before starting movie night, use the test links under **More options**. Open the host view in your normal browser and the partner’s view in a separate private window. Two tabs in the same browser profile share a session. Local links only work on the PC.

### Talking during the movie

- **Chat.** Tap the speech bubble on the player or in the waiting room. The movie keeps playing above the messages, or beside them in landscape. A message written without a connection is sent when the phone reconnects. Tap **Retry** if one could not be sent.
- **Photos.** Tap the picture icon in the message field, choose a photo and send it, with or without words. Tap a photo to see it full size. Close it with the X or pull it away. The arrow saves a copy.
- **Reactions.** Double-tap the picture to send a heart. More emoji are under the smiley in landscape and below the title in portrait. Reactions are not saved, and nothing is sent while you are disconnected.
- **GIFs.** Before the date, copy `.gif` files into `media/gifs/` on the PC. Each can be up to 5 MB and 1024 pixels per side, with 60 in total. The first six by file name load in advance, so start your favorites with `01`, `02` and so on. The tray shows six at a time to keep the connection free for the movie controls. **More options** on the dashboard shows how many are ready and why any were skipped. File names stay on the PC.
- **Quiet mode.** Tap the bell in chat to hide message previews, emoji and GIFs over the movie on your phone only. Messages still wait in chat. With the phone’s reduced motion setting, reactions and GIFs appear as still pictures.

### Surprises, for the host only

1. After connecting the phones, tap **Surprises** in the waiting room, or the gift on the landscape player. Your partner has no such button and gets no sign that anything is planned.
2. Choose hearts, a letter or a photo. **Preview** shows exactly what your partner will see and sends nothing.
3. Send it right away, pick a movie time, or save it for later. **At the end** suits a final letter.

- Times follow the movie, so pausing also pauses the schedule. Each surprise appears once, even after rewinding. Jumping forward past one marks it **Skipped**, and you can open it and send it yourself.
- If your partner is offline, the surprise waits for them. Several at once arrive one after another. Tap a waiting surprise to cancel it.
- Add photos before the movie. Opening the photo picker hides the page on some phones, which pauses the film for both of you.
- In quiet mode your partner sees only a small gift button. Opened or dismissed surprises stay in chat until the room ends.
- **End movie night**, **Start movie night** and restarting the server return unsent surprises to **Saved** with their times, and erase delivered ones. Schedule them again for the next movie night.

### First setup on another PC

Use Node.js 24 LTS with npm. Run the following in PowerShell from the project directory. **Start UsFlix.cmd** does the install and build steps for you, on first run and after pulling new code.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

The ngrok connection is part of the installed packages, so there is no separate program. Sign up for a free account, copy your key from [the ngrok dashboard](https://dashboard.ngrok.com/get-started/your-authtoken) and paste it into **Set up once**. It is saved only on this PC, in `data/ngrok.key`, which Git ignores. Treat it like a password. The address stays closed until you choose **Start movie night**. Keep the PC awake and online.

### Troubleshooting and privacy

- A link is consumed only when someone joins. Unused links expire in one hour. Tapping a used link again works only on the phone that joined with it. Make a new link from the dashboard if someone opens the wrong browser or loses their session. Replacing a link that a phone has joined with clears messages and voice notes. Replacing an unused one clears nothing. Treat both links as private.
- Progress is stored locally in `data/playback.sqlite` by sampled file fingerprint and byte count. The server writes the position every five seconds while playing and when pausing or ending the room. Use **More options → Clear saved positions** on the PC after ending the room to remove all saved positions.
- **Offline, will rejoin** on the dashboard means the phone still has its place and can return by itself. It does not need a new link.
- Your ngrok address stays the same, but every movie night has new links. If UsFlix restarts, your position and unsent surprises are saved. Start movie night again and share the new link. A short internet drop reconnects by itself.
- **Another program is using port 4170** means UsFlix cannot start until that program closes.
- The free ngrok plan allows [1 GB of data and 20,000 requests a month](https://ngrok.com/docs/pricing-limits/free-plan-limits). The movie never goes through it, so normal evenings should stay far below that. GIFs and photos use the most.
- **No sound is playing** or **No picture is showing** during the check means this phone cannot decode part of the file. Films with AC-3 or DTS sound often do this. Use a copy with H.264 video and AAC sound on both phones.
- Match checks compare file size, duration and a digest of small samples. Movie files stay on the phones. Only metadata, playback commands and the messages, reactions, GIFs, photos and voice clips you share go through the room. The local dashboard is on a separate loopback listener. Traffic through ngrok uses HTTPS but is not end-to-end encrypted between the viewers.
- The last 500 messages, 100 voice messages of up to 30 seconds and 100 chat photos live in server memory only, until movie night ends. Chat photos are made smaller on the sender's phone, which also removes their location data. The browser converts them to mono 16 kHz WAV. SQLite is included with Node.js. No separate database server or FFmpeg installation is required.
- Surprises and their photos are stored on this PC, in `data/playback.sqlite` and `media/surprises/`, until you delete them, or until the room ends after delivery. Photos are resized on your phone, which also removes their location data. Your originals are not changed. **Clear saved positions** removes positions only.
- If a movie fails to play, check both image and sound in a short compatible MP4 first. The app does not convert movies or open protected offline downloads from streaming apps.

### Verification

`npm.cmd test` builds the project and tests the timeline, invitation rules, server permissions, chat delivery, GIF checks, and the timing and secrecy of surprises. It also rehearses two complete dates with a restart between them, using a stand-in for ngrok so nothing becomes public. To run the two-browser tests, install desktop Chrome and point to a local test MP4 with sound lasting at least 40 seconds. Use a small test clip because this test makes a modified copy in memory to exercise the mismatch warning.

```powershell
$env:USFLIX_MOVIE = 'C:\path\to\sample.mp4'
npm.cmd run test:phones
```

The browser tests cover playback, conversation and surprises at the same time on separate local servers. They use separate Chrome contexts, in-memory progress databases and simulated microphones. They never open a public address. For an additional compatibility check, install the Playwright WebKit browser and set `$env:USFLIX_WEBKIT = '1'` before running the browser test. This replaces the guest browser and omits microphone testing. On Windows WebKit, a plain video element also rejected local MP4 object URLs on our test machine. In that case the optional check verifies the error path and reports the playback test as skipped. This does not establish whether iOS Safari works.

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
