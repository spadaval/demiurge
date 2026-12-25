---
schema: atelier.review
schema_version: 3
round: 4
commit: 93e86cbf89fb437c5f35b13017b58e910ad7f406
reviewers:
- thread:delegated-task:command%3Amcp%3A67f9d735-7c94-44fc-b773-71c641bf1c91%3Adelegate-task%3A46641489-358a-4eb3-be25-c6a6137881e2
model: null
verdict: conditional
created_at: 2026-12-25T11:15:14.406Z
---

## Summary

### What I checked and how

- Read `.atelier/missions/worldcrafter-mtnr/notes.md`, decision 4 in `.atelier/missions/worldcrafter-mtnr/decisions.md`, round 3 review `3-2yt8.md`, the item Report at `93e86cbf`, and the full diff of the fixes since `b4a3637a` (`7295c964` through `9f39436b`) across `app/src/undo/`, `app/src/storage/`, `app/src/sync/`, `app/scripts/merge-trial.ts`, and `docs/rebuild/`.
- Verified every required fix at its cause and checked that its test fails without the fix:
  1. **Finding 3 (`3-2yt8.3`, relisting across all non-edit paths):** `listAgain` / `listedAgain` (`app/src/undo/undo.ts`) is now called from `undoChange` (for every `reach !== "edit"`), `rewrite` (`putBack`, `restoreMoment` for document and paragraph), and `becomes` (`restoreWorld`, `makeMain`). Covered by tests in `app/src/undo/merge.test.ts` for world/document/paragraph restores and their undos, Use as Main, restore before taking from list, and 3-version restore+dismiss+undo+merge.
  2. **Finding 4 (`3-2yt8.4`, orphan passage alternatives in `agreedParts`):** `isOrphan` in `app/src/undo/agreed.ts:227-231` removes `version:<id>/*` and skips `versions:<id>` unless `parts.has("branch:" + id)`. Covered by `"a passage keeps its alternatives when only the bases in doubt differ on it"` in `app/src/undo/merge.test.ts` (and checked in `merge-trial.ts:1128-1140`).
  3. **Finding 6 (`3-2yt8.6`, `TOGETHER` field groups in `agreedParts`):** `isSplit` in `app/src/undo/agreed.ts:206-214` uses exported `partsOfUnit` from `app/src/sync/combine/merge.ts` to drop all fields of a group unless every field in the group matches across bases. Covered by `"a scene's book and chapter count as one where the bases in doubt differ"` in `app/src/undo/merge.test.ts`.
  4. **Trial blind spots (`3-2yt8.5` and Finding 3's blind spot) and every remaining allowance in `app/src/undo/merge-trial.ts`:**
     - Dismissing a listed text while `placed <text>` stands in place now records `spare <text>`, which only excuses losing `listed <text>`, never `placed <text>`.
     - Whole-record deletion records `said: Set<string>` at the time of deletion, so `checkMerge` only excuses texts the record held when deleted, not texts edited in afterwards.
     - Remaining allowances in `checkMerge` (`waiting`, `spare`, `settledApart`, `wentBack ? textsIn(base)`, `takenThenDeleted`) were audited line-by-line: none excuses losing placed prose written since the base.
  5. **Version started from a past moment whose source went back (`app/src/storage/indexeddb-versions.ts:298-360`, `app/src/storage/versions.ts:126-153`):** `createVersion` checks `goesBack(since(row, changes, source, seq), labelIn(changes))` and sets `startInDoubt: true` (including across `lineSpans` and other devices' changes). Covered by tests for restore, undone merge, and positive control for ordinary edits only.
  6. **Another device's restore arriving by sync (`app/src/sync/client.ts:789-797`, `app/src/undo/bases.ts:79-97`, `app/src/storage/indexeddb-sync.ts:349`):** `takeIn` computes `reachOfReceived(storage, received, now.version)` and attaches `live.doubts`, which `writeSync` applies via `doubtBases(tx, abort, live.doubts)` in the same `SYNC_WRITE_STORES` transaction. Covered by tests for restore, undone restore-forward, and positive control for edit+undo leaving bases sure.
  7. **New `endsAgain` guard (`app/src/undo/undo.ts:1038-1069`, added in `f7cb2b0a`):** found one bug (Finding 3 below), reproduced on real IndexedDB storage at `93e86cbf`, with a one-line fix.
- Checked out `93e86cbf` detached and ran:
  - `cd app && bun run types && bun run lint` — passed (0 errors, 781 files checked).
  - `cd app && bun test src/undo/merge.test.ts src/undo/world.test.ts src/undo/undo.test.ts src/undo/restore.test.ts src/storage/versions-upgrade.test.ts src/storage/versions.test.ts src/app/versions-dialog.app.test.tsx` — passed (228 pass, 0 fail).
  - `cd app && bun test src/sync/combine/stored.test.ts` — passed (238 pass, 0 fail).
  - Fresh randomized `merge-trial.ts` sweeps on untested seeds:
    - `rule` seeds `2500001..2500120` (900 steps, `dismissals`), `2510001..2510120` (900 steps, `restores`), `2520001..2520120` (900 steps, `deletions`) — 360 runs, nothing lost.
    - `IndexedDB` seeds `2600001..2600008` (300 steps, `dismissals`), `2610001..2610008` (300 steps, `restores`), `2620001..2620004` (400 steps, `deletions`) — 20 runs, nothing lost.
- Could not check: `bun run build` and `bun run check:versions` (no UI files changed since round 3: `git diff 8d06d007..9f39436b -- app/src/app/` is empty).

Approving **conditionally**: all round-3 findings, the trial blind spots, past-moment starts, and synced restores are fixed; only the single `became === "gone"` bug in `endsAgain` (Finding 3) remains, and its fix and regression test are completely specified below.

## Finding 1: Important: listAgain only runs when redoing a merge (isUndoing), so restoring past a merge, dismissing the duplicate listed text, and undoing the restore (or restoring forward to after the merge) silently loses in-place prose
Recommendation: fix now
Was: 3-2yt8.3
Response: fixed in 7295c964001fdbe833cb3213828576fb04c0cc9e
Now: fixed

Verified: `listedAgain` runs on every non-edit change path (`undoChange` when `reach !== "edit"`, `rewrite` for `putBack` and `restoreMoment`, and `becomes` for `restoreWorld` and `makeMain`), and the trial's `spare` tracking closes the finding-3 blind spot. All added tests pass.

## Finding 2: Important: agreedParts keeps orphan versions:<branch> and version:<branch>/* when bases differ on branch:<branch>, silently deleting alternatives from a surviving passage
Recommendation: fix now
Was: 3-2yt8.4
Response: fixed in 7295c964001fdbe833cb3213828576fb04c0cc9e
Now: fixed

Verified: `isOrphan` in `app/src/undo/agreed.ts:227-231` removes `version:<id>/*` and skips `versions:<id>` whenever `branch:<id>` is not in the agreed base, and `merge-trial.ts:1128-1140` checks surviving passage alternatives. The regression test passes.

## Finding 3: Important: endsAgain treats became === "gone" as settled, silently losing taken prose when undoing a restore that deleted its document
Recommendation: fix now

In `app/src/undo/undo.ts:1063-1068` (`endsAgain`, added in `f7cb2b0a`):

```ts
  return new Map(
    [...changed].filter(([key, [ended, became]]) => {
      const text = texts.get(key);
      return !ended || became || !text || !sameText(text, stood);
    }),
  );
```

When `listAgain` runs during a restore that deletes a document containing a previously settled text (`stands === null`), it transitions the conflict entry from `ended: "taken"` (or `"dismissed"`) to `ended: "gone"` (`became === "gone"`). Once the document exists again, `ended: "gone"` is **open** (`openConflict` / `agreed.ts`), not settled. Because `became` (`"gone"`) is truthy, `endsAgain` fails to filter out `["taken", "gone"]` even when `stands` does not match `stood`, allowing `relist` to change the listing from `"gone"` back to `"taken"` without restoring the prose.

**Reproduced on real IndexedDB storage at `93e86cbf` (no dismissal anywhere in the sequence):**
1. Start `Main` on `baseWorld()`, record `seq0`. Add a new document `d9` with paragraph `p1: ‹mine›`.
2. Fork `v` from `Main`. In `v`, edit `d9/p1` to `‹other›`; in `Main`, edit `d9/p1` to `‹mine2›`.
3. Merge `v -> Main`: `Main` has `d9/p1: ‹other›` and lists `‹mine2›`.
4. In `Main`, **take** `‹mine2›` from the conflict list (`settleConflict(storage, open.conflict, open.conflict.texts[0])`): `Main` now has `d9/p1: ‹mine2›` in place and `ended: "taken"`.
5. In `Main`, call `restoreWorld(storage, { version: MAIN, seq: seq0 })`: `d9` is deleted, and `listAgain` updates `‹mine2›` from `"taken"` to `"gone"`.
6. Merge `v -> Main`: brings `d9` back to `Main` with `p1: ‹other›`, and `‹mine2›` (`ended: "gone"`) is open in `listConflicts`.
7. In `Main`, call `undoChange(storage, restored.change)`: `planUndo` holds `d9` back (`stayed: 1`, leaving `d9/p1: ‹other›`), and `endsAgain` lets `relist` change `‹mine2›` from `"gone"` back to `"taken"`.
8. **Result:** `listConflicts` is empty, `d9/p1` holds `‹other›`, and `‹mine2›` is `{ placed: false, listed: false }` in both `Main` and `v`.

**Required condition to merge:**
1. In `app/src/undo/undo.ts:1063-1068` (`endsAgain`), treat `"gone"` as open rather than settled:
   ```ts
   const open = (how: Ended | undefined) => !how || how === "gone";
   return new Map(
     [...changed].filter(([key, [ended, became]]) => {
       const text = texts.get(key);
       return open(ended) || !open(became) || !text || !sameText(text, stood);
     }),
   );
   ```
2. Add a regression test in `app/src/undo/merge.test.ts` reproducing steps 1-8 above and asserting `‹mine2›` remains listed in `Main` after `undoChange(restored.change)`.
3. Confirm `cd app && bun run check` passes.
