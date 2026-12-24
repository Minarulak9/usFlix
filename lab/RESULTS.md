# Phase 1 results

Measured on one Windows 10 PC and one Android phone with Chrome 159, 24 December 2026. **Phase 1 is still open.** Nothing here covers an iPhone, a second network or a clean Windows account yet.

## Where it works

| Device | Same PC | Same Wi-Fi | Separate homes | Wi-Fi to cellular | Restricted network |
| --- | --- | --- | --- | --- | --- |
| Windows Chrome | Works | Unverified | Unverified | Unverified | Unverified |
| Windows WebView2 | Unverified | Unverified | Unverified | Unverified | Unverified |
| Android Chrome | — | Works over the phone's own hotspot | Unverified | Unverified | Unverified |
| iPhone Safari | — | Unverified | Unverified | Unverified | Unverified |

### The Android run

The phone gave the PC its internet through its hotspot, so both were on one local network. The saved report says "Mobile data", but the route was a private network address. This is not evidence for cellular or separate networks.

| Check | Result |
| --- | --- |
| Full 30 MB movie, direct | Identical, twice |
| Connection, first picture | 0.5 s, 1.4 s |
| Jump ahead | 0.5 s. Jumping back was not recorded |
| Pauses while loading | None, at the test's limit of 12 Mbit/s |
| Storage | 456 MB/s writing in mixed order |
| Own movie on the phone | Works, 31 MB |
| Away for 74 seconds | Connection kept. The phone paused the movie and it went on afterwards. The download had already finished |
| Camera in a call | 1,299 frames came back |
| Microphone, and a call during a movie | **Not tested.** Neither was on, and the page wrongly accepted that. It no longer does |

Phone-sized windows in desktop Chrome check the layout only. They say nothing about a phone's storage, sound or video support.

## Playback modes

| Mode | Result on this PC |
| --- | --- |
| A movie already on the device | Works |
| Download, then watch | Works. A 2.2 GB file arrived identical |
| Download & Watch, index at the front or the end | Works, with jumps both ways to parts not downloaded yet |
| Variable bitrate, keyframes far apart | Works. Jumps take longer |
| Fragmented MP4 | Not supported while downloading. It is explained before the download |
| Sound the browser cannot play (AC-3) | Refused with a reason before the download |
| Damaged index | Refused without hanging |
| No direct path | Says so and offers the local copy |

## Measurements

| Check | Result |
| --- | --- |
| 2.23 GB, 50 minutes | 262 s, about 8 MB/s, while the movie kept playing |
| Checking all 2.23 GB afterwards | 19 s |
| Memory | 53 MB peak in the helper, 19 MB in the page |
| Waiting for the first picture in that run | 8.9 s |

- The first connection in a Chrome session blocks for about 3 to 5 seconds on this PC. Later ones take milliseconds. The real app should open one before the viewer taps **Watch**.
- 8 MB/s is with sender, receiver and playback sharing four cores. It is not a network result, and the cause of the limit was not isolated.
- 5 and 10 GB downloads were not run, because the disk has too little free space. Reading beyond 4 GiB was tested in the helper with a 10 GiB sparse file.

## Decisions the evidence supports

- **Pion helper as a separate program.** Two viewers received byte-identical data at once. It ends when its owner is closed or killed.
- **No external ICE servers.** The helper is given none. Whether that is enough between homes is the main open question.
- **An own small index reader and remuxer.** Every sample agrees with MP4Box.js, and FFmpeg decodes the rebuilt video to the same pictures and sound. MP4Box.js stays a development dependency.
- **Parts are stored in arrival order.** Writing far ahead in an empty file made Windows fill the gap first and stalled playback for over 25 seconds.
- **Call during a movie.** It starts nothing by itself and leaves the movie alone. Sound was tested only with simulated devices. A real camera worked on the Android phone and the PC. Echo, Bluetooth, locking and interruptions are unverified.

## Desktop package

Bundled Node 26.15.1 loads SQLite, the ngrok module and the helper without a developer's PATH, from a folder with spaces, Cyrillic and an emoji. This ran under the normal Windows account, not a clean one.

A plain NSIS window can show the approved artwork, the 1010 × 594 layout, live progress and styled buttons before WebView2 exists. The buttons are real Windows buttons with drawn states for normal, hover, pressed, disabled and focus. Install, run and uninstall passed.

Differences from the mockup and open points:

- The caption sits below the artwork on a solid panel, not over a gradient.
- Pictures follow the installation steps. There are no slide arrows, install options or privacy link.
- Cancelling while files are copied, a full disk and other failures are untested. NSIS disables **Cancel** during copying.
- Only 100% display scaling was seen. Button pictures for up to 200% are included but unverified.
- Screen readers were not tried. The setup is unsigned.

## ngrok and licenses

The ngrok SDK is MIT or Apache-2.0, Pion is MIT, MP4Box.js is BSD-3-Clause. The service terms are separate. My reading is that embedding the service for hosts with their own accounts may need ngrok's written consent, so that has to be settled before a public release. This is not legal advice. Question to send:

> We are building a free Windows app for private movie rooms. It includes the unmodified ngrok JavaScript SDK. Each host signs up with ngrok and enters their own authtoken, which stays on their PC. ngrok carries the page and room messages, not the movie. Do your terms allow us to distribute this app publicly, or do we need written consent?

The license, copyright notice and terms of use are not drafted. They depend on who holds the rights, which contact to print and whether the source stays public.

## App baseline

- The existing two-person app passes its 27 server tests one after another, and passed three times in a row with files run in parallel. The earlier parallel failures did not come back, so their cause is unknown.
- Its 18 browser tests pass, and so do the lab's 10. In an earlier run, two of each timed out while other heavy work ran on the same PC. All four passed again alone, so time limits are sensitive to load.
