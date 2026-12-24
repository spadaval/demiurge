---
schema: atelier.item
schema_version: 3
id: worldcrafter-avfl
title: Turn on sync, open a world on another device, and settle conflicts
status: building
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-zgie
implementers:
- thread:delegated-task:command%3Amcp%3A1dc74a8f-fd83-4054-8baa-cf881ed93b48%3Adelegate-task%3A01d2d62d-27c6-4017-969b-2e3a9f45753a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:03.141Z
---

## Goal

A writer turns on sync, opens the world on a second device and carries on, and doesn't have to think about it again. When something clashed they are told quietly and can settle it.

## Done when

Shrunk by the lead on 2026-12-24 to what a first trial with Sumeet needs. He called the work a prototype whose worth is unknown, so the shortest way to find out is to get sync in his hands. What left this item is in worldcrafter-aw8b.

- [ ] Settings turns sync on for a world, after the Wiki migration has run. It says that the world, its history and its discussions will be stored on the server, and never sends keys or provider settings.
- [ ] The world chooser lists the worlds on the server and opens one as a new local world, without touching any world already there. A world already on this device isn't offered twice. The name travels with it.
- [ ] Sync runs as decision 9 says, in the writer tab only, one run at a time.
- [ ] Changes arrive in open scenes and articles by the path worldcrafter-cphx built for writing from outside an editor. Unsaved typing is saved first and kept, and the next save records nothing. Fetching doesn't stop the writer typing.
- [ ] No other open screen or form saves over what arrived. Where showing it live is more than a small change, the screen may reload its data or ask the writer to reload. Applying waits and tries again while text is generating or a document can't be saved.
- [ ] A small status says synced, syncing, offline, signed out or needs attention. Local writing goes on in every case. If the API isn't set up on this site, sync isn't offered.
- [ ] Conflicts are listed in one plain place. Each shows both texts and offers to keep this one or take the other. Undoing "take the other" leaves the taken text in place or listed (finding `1-ihoq.3` of worldcrafter-zgie: today it is only in the log). The list says that a dismissed conflict can come back (decision 16's known limit). Sumeet decides how this screen reads: the Report shows a screenshot, and the wording stays easy to change.
- [ ] Sync can be turned off on a device. The local world stays, and the app says that the server copy stays too.
- [ ] One local Chromium trial passes at 1,400 pixels, with two browser profiles syncing through a local Worker started and stopped by the script. `docs/rebuild/sync.md` describes what was built.
- [ ] Applying what a sync received holds every queue an undo holds (trees, outlines, timelines, World entries and story), and an undo holds off a sync the same way. A test lands a sync in the middle of an undo, and one lands an undo in the middle of a sync, on memory and IndexedDB storage: no received text and no undone part is lost. Today the first loses the received text from the document (worldcrafter-jy7w's Report).
- [ ] Two log fetches can't run at once on one world, or a second one does no harm: today two overlapping `fetchLog` calls on a bundle that spans pages make the first fail with a rolled-back storage error (worldcrafter-jy7w, finding `2-4ut6.3`).
- [ ] `cd app && bun run check` passes.

## Scope

In: sync of the version the world is on when it is turned on. If the writer switches to another version, sync pauses and says so until worldcrafter-9xrl. Sessions and requests that haven't arrived say so (worldcrafter-qzzq).

Out: seeing or undoing another device's changes in history (worldcrafter-m2op).
