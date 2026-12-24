---
schema: atelier.item
schema_version: 3
id: worldcrafter-avfl
title: Turn on sync, open a world on another device, and settle conflicts
status: open
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-zgie
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:03.141Z
---

## Goal

A writer turns on sync, opens the world on a second device and carries on, and doesn't have to think about it again. When something clashed they are told quietly and can settle it.

## Done when

- [ ] Settings turns sync on for a world, after the Wiki migration has run. It says that the world, its history and its discussions will be stored on the server, and never sends keys or provider settings.
- [ ] The world chooser lists the worlds on the server and opens one as a new local world, without touching any world already there. A world already on this device isn't offered twice. The name travels with it.
- [ ] Sync runs as decision 9 says, in the writer tab only, one run at a time. A read-only tab shows the status.
- [ ] Changes arrive in open scenes and articles by the path worldcrafter-cphx built for writing from outside an editor. Unsaved typing is saved first and kept, the cursor stays where its text survives, and the next save records nothing. Fetching doesn't stop the writer typing.
- [ ] Everything else on screen is as safe as an open document: World entries, titles, scene plans, discussions, Trash and story trees show what arrived without a reload, and an open form never saves over it. Applying waits and tries again while text is generating, a document can't be saved, or unsaved work is about something that arrived. The status says what it is waiting for.
- [ ] A discussion started on another device can go on here before its agent session has arrived (decision 10).
- [ ] A small status says synced, syncing, offline, signed out or needs attention, with what to do. Local writing goes on in every case. If the API isn't set up on this site, sync isn't offered.
- [ ] Conflicts are listed in one place and marked where they are in the text. Each shows both texts, names the devices, and offers to keep this one or take the other. Going on typing in the paragraph leaves the conflict listed, tested with a writer who is typing there when it arrives.
- [ ] A device whose storage was cleared, a copied browser profile and an expired sign-in each lead to a tested message and a way on.
- [ ] Sync can be turned off on a device. The local world stays, and the app says that the server copy stays too.
- [ ] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch, with two browser profiles syncing through a local Worker started and stopped by the script. PRODUCT.md, DESIGN.md and `docs/rebuild/` describe it.
- [ ] Applying what a sync received holds every queue an undo holds (trees, outlines, timelines, World entries and story), and an undo holds off a sync the same way. A test lands a sync in the middle of an undo, and one lands an undo in the middle of a sync, on memory and IndexedDB storage: no received text and no undone part is lost. Today the first loses the received text from the document (worldcrafter-jy7w's Report).
- [ ] Two log fetches can't run at once on one world, or a second one does no harm: today two overlapping `fetchLog` calls on a bundle that spans pages make the first fail with a rolled-back storage error (worldcrafter-jy7w, finding `2-4ut6.3`).
- [ ] `cd app && bun run check` passes.

## Scope

In: sync of the version the world is on when it is turned on. If the writer switches to another version, sync pauses and says so until worldcrafter-9xrl. Sessions and requests that haven't arrived say so (worldcrafter-qzzq).

Out: seeing or undoing another device's changes in history (worldcrafter-m2op).
