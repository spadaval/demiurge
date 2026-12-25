---
schema: atelier.review
schema_version: 3
round: 1
commit: f9c15159c22fc98e40f3903094f4845ad1bb7299
reviewers:
- thread:delegated-task:command%3Amcp%3A56631e43-5197-43f3-a4ff-116917bcbb02%3Adelegate-task%3A157c1ca1-ff82-42e4-adc1-67dc67a66865
model: null
verdict: approve
created_at: 2026-12-25T02:11:49.321Z
---

## Summary

Checked the full diff `master...f9c15159c22fc98e40f3903094f4845ad1bb7299` (`.atelier/items/worldcrafter-kywx/item.md`, `AGENTS.md`, `docs/glossary.md`, `docs/shaping/version-model.md`) against all four Done When criteria, the merged mission plan (`.atelier/missions/worldcrafter-mtnr/{mission,decisions,architecture}.md`), and the current codebase (`master` `3222b228`, confirming no files under `app/src/storage/`, `app/src/undo/`, `app/src/sync/`, `app/src/worker/`, `app/src/generate/shared-settings.ts`, `app/src/app/history-session.ts`, or `app/scripts/sync-server*` changed since `9d3401b2`):

- **Agreement with mission `worldcrafter-mtnr`:** Verified `docs/shaping/version-model.md` covers how versions work today, what is wrong, the chosen design (Main as a moving name, three-way merge using `app/src/sync/combine/`, stored bases with a version living on after merge, dropping `WorldVersion.base`, syncing versions, per-push fingerprints, and bringing one change across), and prior art. Confirmed agreement with `decisions.md` and `architecture.md`, including that a merge base is not stored as a `start`, that model settings must not naively follow the Main role, and that a base stops counting when its merge is undone or the target is restored before it.
- **Agreement of glossary and shaping page with the code:** Verified every referenced file path exists and checked named symbols and behaviors directly against source: `splitRecord`, `createReplay.apply`, `stateDigest`, `ChangeWho`/`ChangeWhy`, `LOGGED_COLLECTIONS`, `MODEL_SETTINGS_KEY`, `isLinked` (`change-log.ts`); `MAIN`, `WorldVersion`, `NamedMoment`, `editVersion` (`versions.ts`); `createVersion`, `openVersion`, `createVersions`/`renameToMain` (`indexeddb-versions.ts`); store keys (`historyMeta`, `historyStates`, `historyChanges`, `historyTouches`) and `readWorldAt`/`findStart` (`indexeddb-history.ts`); `DB_VERSION = 15` (`indexeddb.ts`); `renameDevice` (`indexeddb-sync.ts`); `hashRecord` (`canonical.ts`); `makeMain`, `restoreWorld`, `mainChangesSince`, `countFromHere`, `gainedTalk` (`undo/world.ts`); `undoable` (`undo/plan.ts`); `agentWrites` (`undo/agent-marks.ts`) and cross-version search in `document-history.ts`; `onMain`, `nextEntries`, `checkRecords`, `storage.sync.details` (`sync/client.ts`); `remember`, `worldOf`, `changesBetween`, `rebase`, `asDifferences`, `listedKey`, `combinedProblem` (`sync/combine/*`); `draftTabs` (`history-session.ts`); `createSharedSettings` (`generate/shared-settings.ts`); `finish` (`worker/worlds.ts`); `scripts/sync-server/dump.ts` filtering to `'main'`; `history-file.ts` requiring `MAIN`; `versions-dialog.tsx` hiding actions on `MAIN`; `MEMORY_VERSION` (`memory.ts`); and the 4 MB measurement in `docs/rebuild/history.md`.
- **`AGENTS.md`:** Confirmed the `docs/` entry describes both `docs/glossary.md` and `docs/shaping/`.
- **Links and scope:** Ran a script checking every relative file link and `#heading` anchor in `docs/glossary.md` (4 links) and `docs/shaping/version-model.md` (11 links), plus the cross-links from `.atelier/missions/worldcrafter-mtnr/{mission,decisions,architecture}.md` to these two files; all resolved. Verified via `git diff --name-only` that no code files changed.
- **Not checked:** Did not fetch the 62 external `https://` citations in the "Prior art" section over the network, and did not reproduce the out-of-repo scratch script results reported under "What has been tried".

## Size

- **Complexity:** low — documentation-only change adding two markdown pages and one line in `AGENTS.md`, with no code or new moving parts.
- **Value:** high — mission `worldcrafter-mtnr`'s merged plan links directly to `docs/shaping/version-model.md` and `docs/glossary.md`, which are currently missing on `master`.
- **Risk of merging it:** low — docs-only change; any wording or factual inaccuracy is visible and cheap to edit or revert.

The value easily outweighs the cost, and no blocking or non-blocking findings were found.
