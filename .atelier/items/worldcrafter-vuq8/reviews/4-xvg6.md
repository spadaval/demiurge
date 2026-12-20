---
schema: atelier.review
schema_version: 3
round: 4
commit: 1bab20417859c54fe9311326204932d0967146bb
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A8a3c6570-ab1f-410b-9b46-ac545ce93b78
model: gemini-4-neon
verdict: approve
created_at: 2026-12-20T10:24:40.353Z
---

## Summary

Reviewed the full item diff (`master...1bab20417859c54fe9311326204932d0967146bb`, 60 files) and round-4 fix commit (`2f9c220e9227841c8d8b8c77936ae25ae2440158`) against `.atelier/items/worldcrafter-vuq8/item.md`, `.atelier/missions/worldcrafter-o2wm/mission.md`, and `.atelier/missions/worldcrafter-o2wm/decisions.md`.

Verified locally:
- Ran `bun run check` in `app`: `tsc --noEmit`, Biome (`354` files), and all `2,375` tests across `125` files passed.
- Ran `atelier check` and `git diff --check master...1bab20417859c54fe9311326204932d0967146bb`: both passed cleanly.
- Independently reproduced and verified via `bun -e` and full-diff inspection:
  - **v6 writer protection on selection, History, reconnect, and rejected locks (Finding 1)**: Verified `worlds.select(id)` from both `WorldRecovery` and `WorldSwitcher`, direct `openRevisionStorage`, and `reopen()` leave a live v6 writer connected (`disconnected = false`), keep the database at v6, and leave `lastSelected` unchanged. Verified both async rejection and synchronous throw from `locks.request` return `{ role: "reader", problem }` in `acquireWriterLease`, stop `openWorld` and `worlds.select` before opening storage, and replace any initial error in `WorldRecovery` with a single focused `[role="alert"]`. Verified the v6 writer can still save new prose, and after it closes and releases the lock, selecting upgrades in place to v7 with the final save intact, a second v7 reader can select and open the upgraded world, and v6 clients fail with `VersionError`.
  - **Token-checked recovery**: Verified recovering an interrupted v6 creation with a mismatched `creationToken` aborts inside `onupgradeneeded` and leaves the database at v6.
  - **Existing-pad `no_snapshot` retry & ownership errors**: Verified an existing Scratchpad whose `snapshots.save` fails opens read-only (`no_snapshot`) with a single alert, and `save()` awaits `hold.release()`, opens a fresh writable session, clears the alert, and persists edits with `purpose: "world-scratchpad"`. Verified `workspace.holdScratchpad()` on a reserved-ID collision returns `ownership_conflict` with `0` storage reopens.
  - **Sync collisions & legacy deletion repair (`2-66wq.3`)**: Verified racing stale push (`laptop` pad vs `phone` legacy), owner-first pull after a later Scratchpad edit, stale legacy deletion against an offline Scratchpad, and 3-device creation after syncing a legacy deletion (two synced devices share the new Scratchpad cleanly; an offline device that missed the deletion and edited its legacy doc receives `ownership_collision`, preserves its legacy prose, and receives no `storyRecords["scratchpad"]`).
  - **Marker validation & mixed v3/v4 Git history**: Verified ordinary worlds export v3, Scratchpad worlds export v4, `parseWorldFile`/`checkRecordKey`/`storyFromRecords` reject `purpose` on ordinary document IDs, invalid `scratchpad` owner keys, and v3 files carrying Scratchpad records, and a mixed v3/v4 Git bundle exports, imports, and reads checkpoints from before and after Scratchpad creation.
  - **Automatic context, Drafts/routes/tabs, failure paths, and phone controls**: Verified `gatherWorldContext`, `gatherBibleContext`, `buildContext`, `runBookkeeping`, `createGenerator`, `sceneDocuments`, `manuscriptView`, `migrateWorldEntries`, `prepareWiki`, `loadTabs`, `tabRoute`, and `tabOfPath` quarantine `demiurge:world-scratchpad` (including legacy `worldEntries` collisions, direct/encoded `/doc/` routes, and legacy/split saved tabs), and confirmed `@media (max-width: 860px)` sets `min-height: 44px` on `.rail .scratchpad-link` and `.save-problem .scratchpad-retry`.

Not verified: physical phone layout/visual judgment, live Cloudflare Worker sync, deployed service workers, or recovery from a device wipe (outside local review scope and noted as unverified in the item report).

## Finding 1: Important: Selecting a world from `WorldRecovery` or `WorldSwitcher` disconnects a live v6 writer and upgrades its database to v7
Recommendation: fix now
Was: 3-6ofv.1
Response: fixed in 2f9c220e9227841c8d8b8c77936ae25ae2440158
Now: fixed

Verified in `app/src/app/world-management.ts`, `app/src/app/world-startup.ts`, `app/src/storage/indexeddb.ts`, `app/src/workspace/writer-lock.ts`, `app/src/app/main.tsx`, `app/src/app/world-chooser.tsx`, regression tests (`world-management.test.ts`, `world-chooser.test.tsx`), and independent `bun -e` reproduction: `worlds.select` now acquires and holds the destination lease around the probe with `allowUpgrade: role === "writer"`, `openRevisionStorage` and `reopen` default to `allowUpgrade: false`, rejected lock requests return a blocking `problem` without falling back to `unguarded` or opening storage, and `WorldRecovery` keeps one current `[role="alert"]` across retries.
