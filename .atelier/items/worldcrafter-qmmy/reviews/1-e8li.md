---
schema: atelier.review
schema_version: 3
round: 1
commit: 228a146cea72efb253cbdf78cdddb7a6aefceac8
reviewers:
- thread:delegated-task:command%3Amcp%3A8cde9f82-237e-4baf-a40f-f3591d65074e%3Adelegate-task%3A13923a13-28f8-47d8-af29-d3ac69fa5c9a
model: null
verdict: approve
created_at: 2026-12-25T03:28:58.294Z
---

## Summary

- **Complexity:** high — introduces a new merge subsystem (`app/src/undo/merge.ts`), persistent merge-base state and invalidation semantics (`WorldVersion.bases` + `historyStates` `["base", change, ...]`), backup file version 9, UI actions, and a randomized merge trial (`app/src/undo/merge-trial.ts`).
- **Value:** high — this is the walking skeleton of mission `worldcrafter-mtnr` and retires the only real unknown (three-way version merging and base tracking without losing writing).
- **Risk of merging it:** medium — touches storage transactions, backup export/import, undo, restore, and `Use this version as Main`, though `app/src/sync/combine/` itself is untouched (only exporting `textsIn`) and all merge operations are single undoable edits backed by extensive deterministic and randomized tests.

Value outweighs complexity and risk. Nothing warrants shrinking or rejecting.

### What I checked and how

- Read the full diff (`master...228a146cea72`) against `.atelier/items/worldcrafter-qmmy/item.md`, `.atelier/missions/worldcrafter-mtnr/decisions.md`, and `.atelier/missions/worldcrafter-mtnr/architecture.md`.
- Audited `mergeVersion`, `combineVersions`, `mergeProblem`, `mergePair`, `saveBase`/`dropBases`/`readBase`/`firstStart`/`readArchive`/`restoreArchive`, `undoChange` base invalidation, `restoreWorld` and `makeMain` base handling, `renameDevice` and sync rebase interaction, `versions-dialog.tsx`, `sync-settings.tsx`, and the documentation updates (`docs/rebuild/history.md`, `docs/glossary.md`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/sync.md`).
- Audited all six check allowances in `app/src/undo/merge-trial.ts` against `app/src/sync/combine/conflicts.ts` and `app/src/sync/combine/merge.ts` (`ended === "gone"` waiting texts, `combineTexts` dismissing a base-agreed text overwritten on the other side, `wentBack` allowing texts remembered from an older base via `lost`, and `joined`/`tookBack` tracking). Each matches `docs/rebuild/sync.md` and does not hide lost text.
- Independently probed subtle scenarios with ad-hoc scripts (conflict annotations surviving merged document deletion and subsequent undo; backup file version after undoing the only merge).
- Ran:
  - `cd app && bun run types && bun run lint` — passed (0 errors, 757 files checked).
  - `cd app && bun test --concurrency=2` — passed (5,838 pass, 0 fail across 242 files).
  - Fresh randomized `merge-trial.ts` sweeps on untested seeds:
    - `rule` seeds 50001–50100 (1,200 steps): nothing lost (319 edits, 113.9 merges/run, 782 merges taken back).
    - `rule` deletions seeds 60001–60100 (900 steps): nothing lost (155 edits, 89.6 merges/run, 351 merges taken back).
    - `IndexedDB` seeds 501–506 (500 steps): nothing lost (172 edits, 44.0 merges/run, 21 merges taken back).
    - `IndexedDB` deletions seeds 601–606 (500 steps): nothing lost (116 edits, 51.5 merges/run, 13 merges taken back).
  - `cd app && bun run build && bun run check:versions` — passed at 320, 860, and 1,400 px (5,000-change merge took 739 ms).
- Could not check: visual inspection of screenshots from `check:versions` (automated layout/target/focus assertions passed at all three widths).

## Finding 1: Useful: A backup after undoing the only merge writes file version 8 with a version-9 field

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A1c5f0e53-c09c-4963-a8db-5e3bfa91bbf0%3Adelegate-task%3A7a0c9d88-13f0-4f27-903d-006f14643e30: Fixed in worldcrafter-qmmy before it merged: a backup is file version 9 whenever a version lists a merge

In `app/src/storage/world-file.ts` (`worldFileVersion`), a backup with history uses version 9 only when `history.bases` is present (`history.bases ? WORLD_FILE_VERSION : RECORDED`). In `app/src/storage/indexeddb-versions.ts` (`readArchive`), `history.bases` is omitted when there are no live `["base", change]` states.

When a writer merges two versions and then undoes (or restores past) that only merge, `dropBases` removes the state from `historyStates` and `historyMeta` while keeping `{ change, into, seq, dropped: true }` in `WorldVersion.bases`. Exporting with history then produces a file claiming `version: 8` with `history.bases: undefined` while `history.versions[i].bases` is still present. I reproduced this directly (`version: 8`, `history.bases: undefined`, `v.bases: [{ ..., dropped: true }]`).

The current build imports the file without losing anything, so this does not lose text or make versions disagree. However, an older version-8 build rejects `WorldVersion.bases` as an unexpected key rather than refusing the file as unsupported version 9. Changing `worldFileVersion` to check `Boolean(history.bases || history.versions.some((v) => v.bases))` will keep version 8 files strictly version-8 compatible.

## Finding 2: Useful: A no-op merge or Use as Main that saves a base without writing a log entry records `log.next` as its `seq`

Recommendation: defer

In `app/src/undo/merge.ts` (when `from` changed since the base and `into` independently made the exact same change, so `wrote === false` yet `saveBase` is queued) and `app/src/undo/world.ts` (`makeMain` when Main already matches the version, so `wrote === false` yet `saveBase` is queued), `batch` runs `saveBase` with no record writes. `recordWrite` sees zero record/link changes and does not append a `HistoryEntry` or advance `log.next`, while `saveBase` records `seq: log.next` — the sequence number that the next unrelated change in the world will receive.

This is conservative and does not lose text or cause versions to disagree: restoring to a moment before that next change drops the base (falling back to an older base, which at worst re-lists a text), and restoring to or past that change keeps it. Recording `log.next - 1` when no entry is written would avoid tying an entry-less base's `seq` to an unrelated later entry.
