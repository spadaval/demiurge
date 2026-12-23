---
schema: atelier.mission
schema_version: 3
id: worldcrafter-ezlm
title: Write on one device and carry on from another, with one history shared between them
status: open
labels: []
lead: mcp:a74d37f6-8309-493e-a9ef-de12e71d1607
planners:
- b559b704-a472-454b-a6a6-832ffec633d0
ready: null
created_at: 2026-12-23T05:19:00.000Z
---

## Why

Sumeet asked for this plan on 2026-12-23, after questioning the sync design that exists: "yes, write the sync plan with IndexedDB and D1. Get it reviewed, then spin up a thread to implement it."

A world lives in one browser. The sync code written in November (`app/src/sync/`, `app/src/worker/ledger.ts`) was never switched on, and it no longer fits. It picks a winner for a whole scene, drops the losing edit to most other records, knows nothing of versions and needs a Durable Object for each world. Since then mission worldcrafter-cele has given every world a log of its changes. Sumeet wants sync to carry that log, wants the world stored on the server in one database shared by all worlds, and wants as little translation as possible between browser and server.

The server copy is also the base for two later things Sumeet named: agents reaching a world through MCP (worldcrafter-76it) and publishing stories.

## Outcome

A writer turns on sync for a world, opens it on another device, and carries on. Each device keeps the whole world and works offline. When it is back online, changes flow both ways without the writer doing anything.

If two devices changed different paragraphs or different records, both changes are there. If they changed the same one, the writer sees one of them in place, is told, and can take the other. Nothing written is lost without being shown.

The history is one history: a change made on the laptop can be seen and undone on the phone.

The server holds each world's log and its current records in one D1 database, in the same JSON the browser stores.

## Success criteria

1. **Devices agree.** A property test runs three simulated devices through long random runs: edits, deletes, block and scene moves, accepted AI text, undo, going offline, and syncs that fail before, during and after the server commits. After every device has synced, all of them and the server's records hold the same world, compared record by record, and the app can load it.
2. **Nothing is lost in silence.** In the same runs, every piece of text or field a device saved is in the final world, or was replaced or deleted by a change made with it in view, or is listed as a conflict with its text. Tests name each case in decision 3.
3. **An open editor is safe.** Changes arrive in an open scene while the writer types. Unsaved typing is kept, the cursor stays where its text survives, no reload is needed, and the next save doesn't push older text over what arrived.
4. **History crosses devices.** A change made on one device is listed on the other with who made it, and undoing it there reaches the first device. The request behind AI text can be read on either.
5. **Versions sync.** A version started on one device can be opened on the other, and switching versions between syncs never mixes them.
6. **It fits the free plan.** For the simulated heavy year in `bun run measure:history`, `docs/rebuild/sync.md` records server storage, rows written on the busiest day, the size and time of a first download, and the bytes one save sends. Storage for the log and records is under 150 MB. If requests and sessions take the total past 300 MB, the figures and choices go to Sumeet.
7. **It survives trouble.** Offline, signed out, server error, a full or missing database, a page closed mid-sync and a browser whose storage was cleared each leave local writing usable and say what to do.
8. **The old design is gone.** The record-by-record protocol, the ledger, the Durable Object code and the writing of `sync_conflict` snapshots are removed. World files that hold such snapshots still open for as long as mission worldcrafter-cele keeps that format.
9. `cd app && bun run check` passes on each item and on assembled master. Local Chromium trials cover the sync screens at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md, DESIGN.md and `docs/rebuild/sync.md` describe the result.
10. **It works live.** Sumeet writes on a laptop, carries on from a phone and comes back, on the deployed site.

**For Sumeet to judge:** whether the conflict screen makes sense at a glance, and whether sync can be left alone.

**Not proven when this closes:** two people writing in one world, Safari unless Sumeet's phone uses it, and worlds larger than the simulated year.

## Scope

In order:

1. **Walking skeleton.** worldcrafter-jy7w: one device writes and another receives, through D1, in tests.
2. **Combining.** worldcrafter-tpzx: both devices changed the world.
3. **In the app.** worldcrafter-avfl: turning sync on, opening a world on another device, open editors, status and conflicts.
4. **What explains the text.** worldcrafter-qzzq: stored requests and agent sessions.
5. **History and undo across devices.** worldcrafter-m2op.
6. **Versions.** worldcrafter-9xrl.
7. **Going live.** worldcrafter-zcsu, with Sumeet. It can go live with Main only, before worldcrafter-9xrl.

This replaces worldcrafter-zvj0, which is dropped.

Out of scope:

- MCP access and publishing. This mission only leaves the records where they can be read.
- Several people in one world, live cursors and merging inside a paragraph.
- SQLite in the browser. IndexedDB stays.
- Deleting a world's server copy from the app, and thinning history.
- Merging two worlds that were made apart.

The choices are in [decisions.md](decisions.md), and what was checked in the code is in [architecture.md](architecture.md).

## Authority

Sumeet decided on 2026-12-23: IndexedDB on devices, one shared D1 database, the log is what devices exchange, no database for each world, and implementation after review. The lead decides reversible engineering and layout within `DESIGN.md`.

Ask Sumeet before creating or changing anything in the Cloudflare account, using credentials, spending, or widening the scope. Pushing master deploys the live site, so nothing may add a database binding or turn the API on before worldcrafter-zcsu. No dev servers, watches or skipped checks.

## Plan responses

- 1-21xm.1: fixed in 6e983961f52d2ea4b42b55d0725b0ff72ff3b259
- 1-21xm.2: fixed in 6e983961f52d2ea4b42b55d0725b0ff72ff3b259
- 1-21xm.3: fixed in 6e983961f52d2ea4b42b55d0725b0ff72ff3b259
- 1-21xm.4: fixed in 6e983961f52d2ea4b42b55d0725b0ff72ff3b259
- 1-21xm.5: fixed in 6e983961f52d2ea4b42b55d0725b0ff72ff3b259
- 1-sj3r.1: fixed in d8eb3aa76e2e08b69e49a6e323d5925c2163ec52
- 1-sj3r.2: fixed in d8eb3aa76e2e08b69e49a6e323d5925c2163ec52
- 1-sj3r.3: fixed in d8eb3aa76e2e08b69e49a6e323d5925c2163ec52
- 1-sj3r.4: fixed in d8eb3aa76e2e08b69e49a6e323d5925c2163ec52
- 1-sj3r.5: fixed in d8eb3aa76e2e08b69e49a6e323d5925c2163ec52
- 1-sj3r.6: fixed in d8eb3aa76e2e08b69e49a6e323d5925c2163ec52
- 1-sj3r.7: fixed in d8eb3aa76e2e08b69e49a6e323d5925c2163ec52
- 1-sj3r.8: fixed in d8eb3aa76e2e08b69e49a6e323d5925c2163ec52

## Authorization

- Go-ahead from Sumeet for the plan at 2ad07cff5bb4c6efc3816f93778b1e67c158c933, relayed by b559b704-a472-454b-a6a6-832ffec633d0, 2026-12-23T05:37:00.998Z: yes, write the sync plan with IndexedDB and D1. Get it reviewed, then spin up a thread to implement it.
