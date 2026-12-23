---
schema: atelier.item
schema_version: 3
id: worldcrafter-zvj0
title: Enable app sync without overwriting open documents
status: dropped
mission: null
labels: []
priority: medium
blocked_by:
- worldcrafter-ji5d
- worldcrafter-psh6
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-11-23T05:32:56.178374697Z
---

## Goal

Make the sync backend from `worldcrafter-ji5d` usable from the app so the writer can switch between laptop and phone without an open editor saving stale in-memory prose over a pulled revision. The backend item intentionally leaves `syncWorld` uncalled; `docs/rebuild/sync.md` describes this integration gap.

## Done when

- [ ] The world's writer tab can run sync with persistent device identity and per-world sync state, with a visible control and a status for success, offline, signed-out, conflicts and rejected records.
- [ ] Sync flushes open document sessions before pulling, coordinates with local mutations throughout the run, and reloads or replaces affected in-memory sessions before they can save again. Read-only tabs do not push, and overlapping sync runs are serialized.
- [ ] A test with a live document session shows that an offline local edit is snapshotted when a newer server revision wins and that later autosave cannot push stale prose over that revision. Another test covers editing or an agent write during sync without silently losing that edit.
- [ ] The Wiki migration (`prepareWiki`, `app/src/story/wiki.ts`) and sync agree: a device that holds an unlinked record and receives another device's migrated record for a same-named legacy entry (`entry-<documentId>`) ends with one record, references and prose intact, whichever of migration and sync ran first; or the case is ruled out by when `prepareWiki` runs. The reproduction is review finding `3-wpul.1` of `worldcrafter-htym`; decision 7 in `.atelier/missions/worldcrafter-ux8o/decisions.md` says why it was left to this item.
- [ ] Switching versions can't push one version's records over another's synced copy. Sync state (`app/src/sync/state.ts`) is keyed by world and knows nothing of versions, while a switch replaces the world's records in place, so today the next sync would push the swapped-in records as ordinary edits. The replaced version's records are cleared without tombstones, so the server would end with a mix of both. Settle the rule, such as syncing each version separately or syncing only Main, and write it in `docs/rebuild/sync.md`. A test switches versions between two syncs and shows that the server's copy and a second device stay right.
- [ ] After each sync, a device can recover the text of the last revision of a record it shared with the server, not only the hash it keeps today. Sync notes its position in the change log (worldcrafter-psh6), and a test edits a synced document several times and reads the shared text back. This keeps a later merge by paragraph possible; the merge itself is out of scope.
- [ ] Offline and failed sync leave local work usable and report a recoverable error; `cd app && bun run check` passes.

## Scope

In: app and document-session integration of the existing sync client, writer-tab coordination, sync controls and status, and regression tests.

Out: live deployment, Cloudflare resources, domain cutover, multi-user collaboration, merging two devices' edits by paragraph, and sending history between devices.

## Report

Dropped: Replaced by mission worldcrafter-ezlm, which syncs the change log through one D1 database. Its version, shared-base, open-editor and Wiki migration requirements are carried over there.
