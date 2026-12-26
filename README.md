# UsFlix

A private movie room for up to eight people, on phones and PCs. Your Windows PC is the host.

**Just want to watch?** [Read the easy guide](GUIDE.md).

**Returning to development?** [Read the handoff](HANDOFF.md).

**UsFlix 2.0, phases 2 to 7.** The host chooses a movie on the PC, opens a room and shares one link and a four-digit PIN. Everyone plays their own copy of the file, or downloads it from the host. The PC keeps the group in sync. People can also join a voice and video call. See the [implementation plan](USFLIX-2-IMPLEMENTATION-PLAN.md). Testing on a real iPhone is still pending.

## Host a movie night

Follow the [easy guide](GUIDE.md) for the steps. The details behind them:

- **The dashboard** is at [127.0.0.1:4170](http://127.0.0.1:4170) and answers only on this PC. Starting UsFlix twice only opens it again.
- **The movie file** is opened read-only and never copied or changed. Guests never receive its path or file name, only the title you choose.
- **The invitation** is one link for everybody, valid for 12 hours. The PIN is shown separately and is never part of the link. After five wrong PINs in five minutes a phone has to wait, longer each time. After 50 wrong PINs in one room the PIN stops working until you make a new one.
- **Your own devices** connect from the dashboard, not with the invitation. The code for your phone works once, for ten minutes. Your phone can watch or be only a remote control.
- **Starting** needs one ready person. Starting without somebody is always a separate, named choice.
- **A phone call, a hidden page or a lost connection** stops only that device. In a room of two the movie also waits a moment later, so nobody watches alone.
- **Slow playback** on one device makes the group wait for up to 15 seconds. After that the others go on, and the slow device catches up.
- **Sync.** A lasting gap closes by playing 3 to 6% faster or slower for a while, a big one with one jump. Each device learns how long a jump takes and aims ahead by that. Safari stops the picture at every change of the speed, so there only a jump is used, and a gap of up to 0.6 seconds stays.
- **Subtitles** in SRT or VTT format stay on the device that opened them. Their timing can be shifted there.

### Sending the movie and calls

- **Direct only.** The movie and calls go straight between the PC and each device, encrypted, and never through ngrok. No outside server helps to find a way, so some networks cannot connect. The same Wi-Fi is the most reliable. UsFlix then says so and offers the person's own copy.
- **Downloads are off** until the host allows them, and off again for every new movie. Two people download at a time and the others wait in line. The host can change that and limit the upload.
- **Another website** can carry the movie instead. The host uploads it to a site such as SwissTransfer, MEGA or Google Drive and pastes the link. Friends then see a button in the room. UsFlix never uploads anything itself, and the link is forgotten with the movie.
- **Every part is checked** with SHA-256. After a reload or a lost connection the download goes on with what is missing. When the host stops sharing, unfinished copies stop playing and complete ones stay.
- **The complete movie opens by itself** and then plays from the device, without needing the connection. If a browser cannot open it, the page asks to save it and choose the saved file.
- **Watch while it downloads** is a choice for people who do not want to wait. It needs an ordinary MP4, a browser that can do it and a connection faster than the movie.
- **A call never starts by itself.** People join with the microphone and camera off. At most four cameras can be on. A slow connection keeps the voices and pauses the cameras. Nothing is recorded.

**Test on this PC.** Before opening the room, use **Settings → Help → Try it on this PC** and open the link in a private browser window. Two tabs in the same browser profile share a place.

### Talking during the movie

- **Chat.** Tap the speech bubble on the player or in the waiting room. The movie keeps playing above the messages, or beside them in landscape. A message written without a connection is sent when the phone reconnects. Tap **Retry** if one could not be sent.
- **Photos.** Tap the picture icon in the message field, choose a photo and send it, with or without words. Tap a photo to see it full size. Close it with the X or pull it away. The arrow saves a copy.
- **Reactions.** Double-tap the picture to send a heart. More emoji are under the smiley in landscape and below the title in portrait. Reactions are not saved, and nothing is sent while you are disconnected.
- **GIFs.** Before the date, copy `.gif` files into `media/gifs/` on the PC. Each can be up to 5 MB and 1024 pixels per side, with 60 in total. The first six by file name load in advance, so start your favorites with `01`, `02` and so on. The tray shows six at a time to keep the connection free for the movie controls. **Settings** on the dashboard shows how many are ready and why any were skipped. File names stay on the PC.
- **Quiet mode.** Tap the bell in chat to hide message previews, emoji and GIFs over the movie on your phone only. Messages still wait in chat. With the phone’s reduced motion setting, reactions and GIFs appear as still pictures.

### Surprises, for the host only

1. On your own device, tap **Surprises** in the waiting room, or the gift on the landscape player. Guests have no such button and get no sign that anything is planned.
2. Choose hearts, a letter or a photo. With several guests, also choose who it is for. **Preview** shows exactly what they will see and sends nothing.
3. Send it right away, pick a movie time, or save it for later. **At the end** suits a final letter.

- Times follow the movie, so pausing also pauses the schedule. Each surprise appears once, even after rewinding. Jumping forward past one marks it **Skipped**, and you can open it and send it yourself.
- Only the chosen person receives it. If they are offline, it waits for them without holding up the others. Several at once arrive one after another. Tap a waiting surprise to cancel it.
- Add photos before the movie. Opening the photo picker hides the page on some phones, which stops the film there.
- In quiet mode a guest sees only a small gift button. Opened or dismissed surprises stay in chat until the room ends.
- Ending the room and restarting UsFlix return unsent surprises to **Saved** with their times, and erase delivered ones. Schedule them again for the next movie night.

### First setup on another PC

Use Node.js 24 LTS with npm. Run the following in PowerShell from the project directory. **Start UsFlix.cmd** does the install and build steps for you, on first run and after pulling new code.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run helper
npm.cmd start
```

The ngrok connection is part of the installed packages, so there is no separate program. Sign up for a free account, copy your key from [the ngrok dashboard](https://dashboard.ngrok.com/get-started/your-authtoken) and paste it under **Invite people**. It is saved only on this PC, in `data/ngrok.key`, which Git ignores. Treat it like a password. The address stays closed until you choose **Open the room**.

`npm.cmd run helper` builds a small Windows program from `helper/`. It shows the Windows file window and protects the key, so only your Windows account can read it. It needs Go, which is looked for in `%USERPROFILE%\usflix-tools`. Without the helper you paste the path of the movie instead, and a new key is saved as plain text. A key that is already protected needs the helper, so keep `dist/bin/usflix-helper.exe`.

 Keep the PC awake and online.

### Troubleshooting and privacy

- One link serves every guest. **New link** replaces the link and the PIN, **New PIN** only the PIN. People inside stay in both cases. A removed device cannot come back with the same link.
- Progress is stored locally in `data/playback.sqlite` by sampled file fingerprint and byte count, together with the title you gave the movie. It is saved every five seconds while playing and when pausing or ending the room. Remove single movies or the whole list under **Continue watching** on the dashboard.
- **Reconnecting** on the dashboard means the device still has its place and can return by itself. It does not need a new link.
- Your ngrok address stays the same, but every movie night has a new link and PIN. If UsFlix restarts, your position and unsent surprises are saved. Open the room again and share the new invitation. A short internet drop reconnects by itself.
- **Another program is using port 4170** means UsFlix cannot start until that program closes.
- The free ngrok plan allows [1 GB of data and 20,000 requests a month](https://ngrok.com/docs/pricing-limits/free-plan-limits). The movie never goes through it, so normal evenings should stay far below that. GIFs and photos use the most.
- **No sound is playing** or **No picture is showing** during the check means this phone cannot decode part of the file. Films with AC-3 or DTS sound often do this. Use a copy with H.264 video and AAC sound for everyone.
- Match checks compare file size, duration and a digest of small samples. Movie files stay on their devices. Only metadata, playback commands and the messages, reactions, GIFs, photos and voice clips you share go through the room. The local dashboard is on a separate loopback listener. Traffic through ngrok uses HTTPS but is not end-to-end encrypted between the viewers. The host PC can read what passes through the room.
- The last 500 messages, 100 voice messages of up to 30 seconds and 100 chat photos live in server memory only, until the room ends. Chat photos are made smaller on the sender's phone, which also removes their location data. The browser converts them to mono 16 kHz WAV. SQLite is included with Node.js. No separate database server or FFmpeg installation is required.
- Surprises and their photos are stored on this PC, in `data/playback.sqlite` and `media/surprises/`, until you delete them, or until the room ends after delivery. Photos are resized on your phone, which also removes their location data. Your originals are not changed.
- If a movie fails to play, check both image and sound in a short compatible MP4 first. The app does not convert movies or open protected offline downloads from streaming apps.

### Windows app (test version)

`npm.cmd run app` puts a Windows app together in `dist\app\UsFlix`. It needs [Rust](https://rustup.rs) and the Visual C++ build tools. The finished folder runs on its own with `UsFlix.exe`, without Node, Go or Rust. There is no installer yet, and the app is not signed.

### Verification

`npm.cmd test` builds the project and tests access, group timing, the movie file, chat delivery, GIF checks, and the timing and secrecy of surprises. It also rehearses two complete movie nights with a restart between them, using a stand-in for ngrok so nothing becomes public. To run the browser tests, install desktop Chrome and point to a local H.264 test MP4 with AAC sound of about one minute.

```powershell
$env:USFLIX_MOVIE = 'C:\path\to\sample.mp4'
npm.cmd run test:phones
```

The browser tests cover the dashboard, playback, groups of four, conversation and surprises on separate local servers. They use separate Chrome contexts, in-memory progress databases and simulated microphones, and never open a public address. `node tests/group-sync.mjs <movie> 8` measures how close eight viewers stay. For an additional compatibility check, install the Playwright WebKit browser and set `$env:USFLIX_WEBKIT = '1'` before running the browser test. This replaces the guest browser and omits microphone testing. On Windows WebKit, a plain video element also rejected local MP4 object URLs on our test machine. In that case the optional check verifies the error path and reports the playback test as skipped. This does not establish whether iOS Safari works.

For the real trial use separate networks. Verify sound, pause and seek from each phone, rotate during playback, record a note each way, interrupt one connection and reload one page. End the room, start another with the same movie, and verify the shared resume point. See section 11 of the plan.

## Design history

Version 2 follows the [implementation plan](USFLIX-2-IMPLEMENTATION-PLAN.md). The [first plan](PROJECT-PLAN.md), its [illustrated copy](UsFlix-Plan.html) and the pictures below show version 1, made for two phones.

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
| `client/` | Joining, lobby, player and chat, for phones and PCs |
| `desk/` | The host's dashboard, shown only on this PC |
| `server/` | Room access, group timing, movie file, messages and surprises |
| `shared/` | Types and rules that the pages and the server agree on |
| `app/` | The Windows window and the icon next to the clock, written in Rust |
| `helper/` | Movie sending, calls, Windows file window and key protection, written in Go |
| `lab/` | [Phase 1 results](lab/RESULTS.md) and the installer prototype |
| `design/` | [Landscape player](design/UsFlix-Player.png), [mobile screens](design/UsFlix-Mobile.png) and generation prompts |
| `media/gifs/` | Your custom reaction GIFs |
| `media/surprises/` | Personal photos and surprise assets |
| `data/` | Local database and runtime files |

Keep movie files outside the project.

## Windows setup program

`npm.cmd run app` and then `npm.cmd run setup` make `UsFlix-<version>-Setup.exe` in `dist/app`. It installs for one Windows account and needs no administrator rights. Installing a newer version over an old one keeps your saved places and your ngrok key. To remove UsFlix, use **Settings → Apps** in Windows.

The setup is not signed yet, so Windows may warn about an unknown publisher. Compare the file with the SHA-256 checksum that comes with it.

## Creator and license

Created by **Minarul Hoque**. © 2026 Minarul Hoque. All rights reserved.

UsFlix is free for personal, non-commercial use. Selling it, offering it as part of a paid product or service, or publishing your own version needs written permission. See [LICENSE.txt](LICENSE.txt).

Parts by others keep their own licenses. `npm.cmd run app` collects their full texts in `THIRD-PARTY-NOTICES.txt`, next to `UsFlix.exe`.
