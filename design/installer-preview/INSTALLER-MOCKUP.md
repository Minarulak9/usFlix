# UsFlix 2.0 · Windows installer mockup

**Approved visual reference for the Windows installer.** Open [UsFlix-Setup.html](UsFlix-Setup.html) locally in a browser and choose **Install UsFlix** to preview the sequence. It runs offline and makes no changes to Windows. Use the arrows or dots to review individual slides.

The five screenshots below show the intended layout. Build the actual controls and captions as live UI. The [original four illustrations](UsFlix-Installer-Artwork.png) are the source for the left panel. The screenshots include an outer preview background and a Restart link that belong only to the mockup.

## 1 · Welcome

Show the heart-and-play wordmark over the coastal sunset. Keep the version and Windows architecture above the heading. Explain invitation access, download permission, and microphone and camera defaults. Let the user review **Install options** and **Privacy and permissions** before starting.

![Welcome screen with the coastal sunset and the Install UsFlix button](01-welcome.png)

## 2 · Private rooms

Pair the tickets and heart-shaped lock with the invitation link and PIN. Keep the progress bar, current task, completed steps, details and cancel controls visible throughout the slideshow.

![Installation in progress with cinema tickets and a heart-shaped lock](02-installing.png)

## 3 · Download & Watch

Use the cat, popcorn and outdoor cinema scene. Keep the qualification about supported devices and buffering. This feature also requires the host to enable sharing.

![Outdoor cinema illustration beside the room controls installation step](03-download-watch.png)

## 4 · Optional calls

Pair the headphones and rainy window with the choice to join a call. Setup never requests microphone or camera access. The two devices stay off until the user enables them.

![Headphones by a rainy window beside the final installation step](04-calls.png)

## 5 · Ready

Return to the sunset. Show the mint check and **Open UsFlix** only after installation succeeds. Guests need the invitation and PIN. Hosts set up their own ngrok account later in the app.

![Completed setup with joining and hosting guidance](05-finished.png)

## Artwork placement

The [original PNG](UsFlix-Installer-Artwork.png) is 1254 × 1254 pixels. Each square is 627 × 627 pixels. The preview embeds this same PNG so it can be shared as one HTML file. For production, package the original locally once and use these source rectangles. Coordinates start at the top left.

| Slide | Illustration | Source origin (x, y) | Keep visible |
| --- | --- | --- | --- |
| 1 · Movie night, from anywhere. | Coastal sunset | 0, 0 | Both heads, the horizon and town lights |
| 2 · An invitation just for friends. | Cinema tickets | 627, 0 | Heart lock and ticket edges |
| 3 · Start watching as it downloads. | Outdoor cinema | 0, 627 | Screen, sleeping cat and popcorn |
| 4 · Hear every laugh. Join when you like. | Headphones | 627, 627 | Headphones, mug and rain-lit window |

- Clip each square before scaling. Fill the artwork panel proportionally with a centered crop. Use a small inward crop at the seams if filtering reveals a neighboring scene. Never stretch, tile or show the full sheet in the installer.
- Keep the rose heart-and-play mark at top left. Apply a dark bottom fade behind the live captions. Leave the main subject above the text. Keep Previous, Next and four slide indicators reachable.
- Use the preview's 1010 × 594 logical-pixel desktop layout as the starting point. Artwork occupies 53% on the left and controls 47% on the right. Give the window a 15-pixel radius where supported. Allow more height when text scaling requires it.
- Use Segoe UI for controls and Georgia with an italic second line for the illustrated headlines. Match the charcoal panel `#141218`, rose action `#ff91a9`, pink headline accent `#ffb1bf`, mint success `#95eac8` and secondary text `#bbb6c2`.
- During installation, crossfade the art about every 6.5 seconds. Keep the right pane stable. Respect reduced motion and allow keyboard navigation. Finish immediately when setup completes, even if fewer than four slides have appeared.
- Read the actual install state, version and architecture from the package. The percentages, timer and progress milestones in this preview are illustrative. Show clear failure and cancellation states without a success check. Keep privacy statements consistent with the released behavior.
