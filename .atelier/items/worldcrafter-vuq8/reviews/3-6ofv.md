---
schema: atelier.review
schema_version: 3
round: 3
commit: ccb02b7b77567b17dab2fd4b8ffe6f0a6fdcc5e3
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A01de8fc8-f01a-44d4-b051-b6e164437153
model: gemini-4-neon
verdict: changes
created_at: 2026-12-20T10:09:47.060Z
---

## Summary

Reviewed the full item diff (`master...ccb02b7b77567b17dab2fd4b8ffe6f0a6fdcc5e3`, 53 files) and round-3 commit (`ae4c4b648354ca4c90672a512530e0cd1e965769`) against `.atelier/items/worldcrafter-vuq8/item.md`, `.atelier/missions/worldcrafter-o2wm/mission.md`, and `.atelier/missions/worldcrafter-o2wm/decisions.md`.

Verified locally:
- Ran `bun run check` in `app`: `tsc --noEmit`, Biome (`354` files), and all `2,370` tests across `125` files passed.
- Ran `atelier check` and `git diff --check master...ccb02b7b77567b17dab2fd4b8ffe6f0a6fdcc5e3`: both passed cleanly.
- Independently reproduced and verified via `bun -e` and code inspection:
  - **Existing-pad `no_snapshot` retry & single alert**: Opening an existing Scratchpad with a failing `snapshots.save` yields a read-only `no_snapshot` session and suppresses duplicate `<SaveProblem>` alerts in `ScratchpadPage`. Retrying via `save()` awaits `hold.release()`, acquires a fresh writable session (`sameSession = false`, `readOnly = false`, `problem = null`), and persists subsequent edits with `purpose: "world-scratchpad"` intact.
  - **Ownership conflict without DB reopen**: `workspace.holdScratchpad()` on a reserved-ID collision returns `ownership_conflict` with `0` `StorageConnection` reopens.
  - **Stale push, owner-first pull, and legacy deletion collisions (including `2-66wq.3`)**: Verified racing stale push (`laptop` pad vs `phone` legacy), reverse racing stale push (`phone` legacy vs `laptop` pad), owner-first pull after a later Scratchpad edit, stale legacy deletion already on the server vs an independent offline Scratchpad, current-revision deletion push against a live Scratchpad (rejected by the Worker), and 3-device creation after syncing a legacy deletion (both synced devices share the new Scratchpad; an offline device that missed the deletion and edited its legacy doc receives `ownership_collision`, keeps its edited legacy prose, and receives no `storyRecords["scratchpad"]`).
  - **Token-checked recovery & v6 writer protection**: Verified `openRegisteredWorld(..., "reader")` leaves a live v6 writer connected (`disconnected = false`), v6 fails with `VersionError` once upgraded, and interrupted v6 recovery verifies `creationToken` inside `onupgradeneeded`. Found and reproduced an Important gap in v6 writer protection where `worlds.select(id)` (invoked from `WorldRecovery` and `WorldSwitcher`) opens the target database without checking the writer lock or passing `allowUpgrade: false`, disconnecting a live v6 writer and upgrading its database to v7 (Finding 1).
  - **Marker validation & mixed Git history**: Verified `parseWorldFile`, `checkRecordKey`, `storyFromRecords`, and `readWorld` reject `purpose: "world-scratchpad"` on ordinary document IDs, invalid `scratchpad` owner keys, and forged v3 files carrying Scratchpad records. Verified ordinary worlds export v3, Scratchpad worlds export v4, and mixed v3/v4 Git bundles export, import, and read checkpoints from before and after Scratchpad creation.
  - **Automatic context, Drafts/routes/tabs, failure paths, and phone controls**: Verified `gatherWorldContext`, `gatherBibleContext`, `buildContext`, `buildContextPacket`, `runBookkeeping`, `createGenerator`, `sceneDocuments`, `manuscriptView`, `migrateWorldEntries`, and `prepareWiki` exclude `demiurge:world-scratchpad`, audited all `documents.list`/`documents.load`/`worldEntries.list` callers, and checked `@media (max-width: 860px)` `min-height: 44px` on `.rail .scratchpad-link` and `.save-problem .scratchpad-retry`.

Not verified: physical phone layout/visual judgment, live Cloudflare Worker sync, deployed service workers, or recovery from a device wipe (outside local review scope and noted as unverified in the item report).

## Finding 1: Important: Selecting a world from `WorldRecovery` or `WorldSwitcher` disconnects a live v6 writer and upgrades its database to v7

Recommendation: fix now

This change bumps IndexedDB `DB_VERSION` from `6` to `7` (`app/src/storage/indexeddb.ts:48`) and adds `allowUpgrade: false` in `openRegisteredWorld` (`app/src/app/world-startup.ts:108`) specifically so an updated tab cannot disconnect an open v6 writer before the user saves and closes the older tab (`docs/rebuild/world-registry.md`).

However, when `openRegisteredWorld` rejects a reader tab with `"This world needs a different app version. Save and close the other tab, then reload Demiurge."`, `app/src/app/main.tsx:135` renders `<WorldRecovery />`, which lists the active worlds right below the alert as clickable buttons wired to `worlds.select(row.id)` (`app/src/app/world-chooser.tsx:335`). The same `worlds.select(row.id)` path runs when switching to that world from another world's `WorldSwitcher`.

In `app/src/app/world-management.ts:164-175`:

```ts
    async select(id) {
      const found = await rowOf(id);
      if (found.isErr()) return found;
      const row = found.value;
      if (row.state !== "active")
        return refused("This world is removed or awaiting recovery.");
      const opened = await open({ name: worldDatabaseName(id), create: false });
      if (opened.isErr()) return err(opened.error);
      opened.value.close();
      const selected = await registry.select(id);
      return selected.isErr() ? err(selected.error) : ok(row);
    },
```

`select(id)` neither checks the world's writer lock nor passes `allowUpgrade: false`. Calling `open({ name: worldDatabaseName(id), create: false })` invokes `factory.open(name, DB_VERSION)` (`7`), which sends `versionchange` to the live v6 writer (`db.onversionchange = () => db.close()`), closes its IndexedDB handle, and upgrades the world database to v7 while the older tab is still open and holding the writer lock. Any subsequent save in the v6 writer fails with `InvalidStateError` and its reconnect fails permanently with `VersionError`, stranding unsaved writing in the older tab—while the updated tab navigates to `?world=<id>` and still opens read-only because the v6 tab still holds the Web Lock.

Reproduced directly via `bun -e` with `fake-indexeddb`, `openWorldRegistry`, `openRegisteredWorld`, and `createWorldManagement` while `"worldcrafter:writer:default"` is held by an open v6 connection:
- `openRegisteredWorld(registry, row, "reader", ...)` failed cleanly with `disconnected = false`.
- `worlds.select("default")` returned `ok`, fired `onversionchange` (`disconnected = true`), upgraded `worldcrafter-default` to version `7`, caused `v6Writer.transaction("documents", "readwrite")` to throw `InvalidStateError`, and caused `factory.open("worldcrafter-default", 6)` to fail with `VersionError`.

Fix by checking the writer lease in `worlds.select(id)` (reusing `current.role` when `current?.id === id`, otherwise acquiring and releasing `acquireWriterLease(options.locks, id)` around the open check) and passing `allowUpgrade: role !== "reader"` to `open(...)` so selecting a world held by a live v6 writer leaves the v6 connection open and returns the version mismatch error (while still allowing switching to an already-v7 world as a reader or an unlocked v6 world). For consistency, also pass `allowUpgrade: role !== "reader"` to `openRevisionStorage` in `app/src/app/history-session.ts:34`. Add a regression test proving `worlds.select(id)` leaves a live v6 writer connected and leaves the database at v6.
