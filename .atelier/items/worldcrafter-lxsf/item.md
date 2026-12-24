---
schema: atelier.item
schema_version: 3
id: worldcrafter-lxsf
title: Put account, sync and backups in one Settings page that lists every world
status: approved
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A7475b1fb-a9e9-447f-8002-63afbd04f314%3Adelegate-task%3Ab25c6915-40c5-42e7-b4e7-69d3ff5a56c8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T17:26:44.101Z
---

## Goal

Sumeet synced a world on the live site on 2026-12-24, opened Settings, and found the sync parts "weird and messy and segmented for no reason". Three sections hold one subject: Account (who is signed in), Sync (this world only) and World file (a name he could not read). He also asked why Sync shows only the open world.

A writer has one question there: where do my worlds live, and how do I get them out? One section answers it.

## Done when

- [x] Settings has two sections, Models and one that replaces World file, Sync and Account. Its name says what it holds in a word or two a writer would use ("Worlds" unless something reads better). Old links to `section=file`, `sync` and `account` open it.
- [x] That section shows, top to bottom: who is signed in with the way in or out (only where the site has accounts); every world, both on this device and on the server, each with where it lives (this device only, synced, on the server only) and the open one marked; then the manuscript download and the backup export and import for the open world.
- [x] The open world's row carries what Sync had: its state, Sync now, turning sync on and off, and what stops it. Another world's row has a way to open it. Nothing a writer could do before is lost, and a site without sync still shows the worlds on this device and the files.
- [x] Conflicts of the open world still show, under its row or directly below the list, and settle as before.
- [x] Sync can be turned on and off for a world that isn't open, from its row. A world open in another tab is refused with a plain sentence.
- [x] A world that is only on the server appears in the world chooser's one list and opens with one choice; there is no separate server section.
- [x] The storage notice does not show while the open world syncs, and still shows for one that doesn't.
- [x] The words follow `sync-words.ts` and `DESIGN.md`. No row repeats in a sentence what its label already says.
- [x] `bun run check`, `bun run build`, `bun run check:settings` and `bun run check:sync` pass. Screenshots of the section are in the item's folder: signed out, signed in with one synced and one unsynced world, with a conflict, and at 390x844.

## Scope

In: `app/src/app/settings*.tsx`, `sync-settings.tsx`, `account-settings.tsx`, their CSS, words and tests, what the list needs from `world-management.ts`, the world chooser (`world-chooser.tsx`) and the storage notice in `shell.tsx`. The last two, and turning sync on for a world that is not open, were added by Sumeet on 2026-12-24 after he opened a synced world on a second device. Out: the sync client and protocol, the Worker, and anything in the Cloudflare account. worldcrafter-xbn5 changes a few lines of `settings.css`; keep clear of the role rows.

## Report

Settings now has two sections, Models and Worlds. Worlds shows who is signed in, one list of every world with where it lives, and the files. Old links to `section=file`, `sync` and `account` open it.

- **Turning sync on for a world that isn't open.** `ServerWorlds.turnOn` and `turnOff` in `app/src/app/world-management.ts` take the world's writer lock and open its storage. The steps they share with the open world moved out of `sync.ts` into `app/src/app/sync-switch.ts`. The sync client, the protocol and the Worker are unchanged.
- **Old text isn't sent.** Before the upload, a closed world gets the clean-up that opening it would do (`clearOldHistory`), so text an old build kept of replaced AI writing doesn't reach the server.
- **A failed upload** leaves sync off for that world and the row says why. Nothing is sent until the writer turns it on again, which goes on from where it stopped. `sync.test.ts` fails it at each of the four steps.
- **The world chooser** has one list. A world only on the server is a row marked "Only on the server", and choosing it downloads and opens it.
- **The storage notice** goes away once the server holds a whole copy, not as soon as sync is turned on. Until the first upload ends there is no copy to rely on.

### Known limits

- A world syncs only while it is open, as before. Turning sync back on for a closed world sends what was written meanwhile when it is next opened.
- If the page closes during a closed world's upload, the list says "Only on this device" until that world is opened, and then the upload goes on. Where the registry already knows of the upload, the row also says it isn't finished.
- The quick menu under the world's name still lists only this device's worlds. Manage worlds, the start page and Settings list all of them.
- Removed worlds, and those whose creation was interrupted, are only in the chooser.

### Screenshots

In `screenshots/`, all from `bun run check:sync <folder>`: `signed-out.png`, `synced-and-unsynced.png`, `conflict.png`, `narrow-390x844.png` and `chooser.png`.

### Responses

- 1-miqn.1: fixed in 28786f9fcba26e107c16b6245dc0b40e82619811
- 1-miqn.2: fixed in 28786f9fcba26e107c16b6245dc0b40e82619811
