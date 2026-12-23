# UsFlix

A private movie room for two phones, designed for Android Chrome and iPhone Safari.

This folder contains the approved designs and the starting project structure. There is no runnable app yet.

## Start here

Open the **[illustrated project plan](UsFlix-Plan.html)** in a browser to review the user flow, technology choices, architecture, build stages and two-phone test checklist. The plan and both images work offline.

Use [PROJECT-PLAN.md](PROJECT-PLAN.md) as the editable source of truth. The HTML file is a snapshot of version 1.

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

The first prototype should test synchronized playback, reconnection and voice messages on both phones over different networks. The planned server runs on the Windows PC, using a temporary Cloudflare Quick Tunnel for testing.
