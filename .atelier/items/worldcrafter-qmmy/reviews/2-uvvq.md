---
schema: atelier.review
schema_version: 3
round: 2
commit: 7f40567675eb7f35c9bdab56c58448b2391fe2c5
reviewers:
- thread:delegated-task:command%3Amcp%3A56cba51a-6751-46a2-8153-9737eb671e7b%3Adelegate-task%3Adf119f11-b6e6-4dd2-a35d-1e31ec7777ef
model: null
verdict: changes
created_at: 2026-12-25T04:23:14.970Z
---

## Summary

### What I checked and how

- Read the full diff since round 1 (`git diff 2237e4a5..7f40567675eb`) alongside `.atelier/items/worldcrafter-qmmy/item.md`, `.atelier/items/worldcrafter-qmmy/reviews/1-e8li.md`, `.atelier/missions/worldcrafter-mtnr/decisions.md`, and `docs/rebuild/sync.md` ("Combining").
- Audited every base-dropping and base-saving path in `app/src/storage/versions.ts` (`withoutBases`), `app/src/storage/indexeddb-versions.ts` (`saveBase`, `dropBases`), `app/src/undo/undo.ts` (`undoChange`, `restoreMoment`), `app/src/undo/world.ts` (`restoreWorld`, `makeMain`, `closesPassage`), `app/src/undo/merge.ts`, and `app/src/storage/world-file.ts` (`worldFileVersion`).
  - Confirmed round 1 Finding 1 is fixed (`worldFileVersion` returns `9` whenever any version has `bases`, live or dropped, verified by `merge.test.ts`).
  - Confirmed the round 1 Finding 2 deferral still holds: an entry-less base gets `seq = log.next` (one too high), which can only drop early and never causes silent text loss under `seq > after`.
  - Confirmed `makeMain` preserving conflict records from the previous base (`agreed`) fixes the reopened-dismissal case on `Use this version as Main`.
- Audited all allowances in `app/src/undo/merge-trial.ts` (the six from round 1 and both new ones in round 2):
  - **Dismissed text dismissed again after a base was dropped** (`endedAs("dismissed", against)` when `wentBack`): matches Known limit 1 and `joinTexts` semantics; only excuses `listed` texts (never `placed` prose) and only when the other side already holds `ended: "dismissed"`. Has a minor run-global `wentBack` looseness noted in Finding 3.
  - **Text taken from a conflict counting as the taker's to remove** (`wrote[side].add(textOf(copy))` on `WRITES`): matches `sync.md` and Known limit 2 (`settle` is the only `WRITES` action that places an unplaced text of the other side, and restores never touch conflict records). Has a minor `undo(settle)` tracking looseness noted in Finding 3.
- Probed edge cases directly on real IndexedDB storage (`TRIAL_STORAGES.IndexedDB.open()` at `7f405676`), reproducing two concrete silent text-loss bugs (Findings 1 and 2) and confirming `undoChange` of `settleConflict` does not lose text in the app.
- Ran at `7f405676`:
  - `cd app && bun run types && bun run lint` — passed (0 errors, 757 files checked).
  - `cd app && bun test --concurrency=2 src/undo/ src/storage/` — passed (671 pass, 0 fail across 25 files).
  - `cd app && bun run build` — passed.
  - Fresh randomized `merge-trial` sweeps on untested seeds:
    - `rule`, seeds 90001–90300 (900 steps): nothing lost (1,954 merges taken back).
    - `rule`, seeds 91001–91200 (900 steps, `deletions`): nothing lost (737 merges taken back).
    - `IndexedDB`, seeds 801–805 (500 steps): nothing lost (20 merges taken back).
    - `IndexedDB`, seeds 901–905 (500 steps, `deletions`): nothing lost (11 merges taken back).
    - `IndexedDB`, seeds 5001–5015 (300 steps, restore/undo/passage/settle-heavy mix): nothing lost.
- Could not check: `bun run check:versions` in headless Chrome (no UI files changed since round 1's run).

## Finding 1: Important: withoutBases keeps an into !== active base after Use as Main on a grandchild version or cross-version restoreWorld is undone or restored past, silently losing text

Recommendation: fix now

In `app/src/storage/versions.ts` (`withoutBases`), a base with `into !== active` is dropped only when `version.bases` already has a dropped entry with `into === active`:

```ts
const takenBack = bases.findIndex(
  ({ into, dropped }) => into === active && dropped,
);
const first = bases.findIndex(
  ({ into, seq }, index) =>
    seq > after &&
    (into === active || (takenBack !== -1 && takenBack < index)),
);
```

That assumes `active` can only have held text from another version (later removed by an undo or restore on `active`) if a merge into `active` was previously recorded in `version.bases` and dropped. That assumption fails whenever `active` is overwritten from another version while `version.bases` is empty: `dropBases({ after: -1 })` is a no-op on `version`, so `takenBack` stays `-1`, and a subsequent merge `into: version` is not dropped when `active` undoes or restores past that overwrite.

Reproduced directly on real IndexedDB storage at `7f405676` in three concrete failing cases:

1. **Grandchild `Use this version as Main` + Undo (reachable from the Versions dialog UI):**
   - Start from `Main` (`b1: ‹b1›`). Fork `W` from `Main`, and fork `V` from `W`.
   - In `W`, edit `b1` to `‹from-W›`; merge `W` into `V` (`V` now has `‹from-W›`).
   - Switch to `Main` and run `makeMain(storage, "v")` (**Use this version as Main**, offered for any non-archived non-Main version in `app/src/app/versions-dialog.tsx`): `Main` now holds `‹from-W›`. (`sources["v"]` is `"w" !== "main"`, so `makeMain` saves no base for `V` or `W`; `W.bases` is still `[]`.)
   - In `V`, edit `b1` to `‹from-V›`.
   - Switch to `W` and merge `Main` into `W`: `W.bases` becomes `[{ change, into: "w", seq }]` with base state `Main` (`b1: ‹from-W›`).
   - Switch to `Main` and undo `makeMain("v")`: `Main` reverts to `b1: ‹b1›`. `withoutBases(W, after, "main", now)` sees `takenBack === -1` and `into === "w" !== "main"`, returns `null`, and leaves `W`'s base intact.
   - Switch to `W` and merge `Main` into `W`: relative to the stale base (`‹from-W›`), `W` is unchanged and `Main` reverted `b1` to `‹b1›`, so `W` is overwritten with `‹b1›`. `‹from-W›` (written by `W` and never cut by `W` or `Main`) is silently lost from `Main`, `W`, and `V`, with no conflict listed.

2. **Grandchild `Use this version as Main` + Restore `Main` (also UI-reachable):**
   - Same steps as (1), replacing undo of `makeMain("v")` with `restoreWorld(storage, { version: MAIN, seq: beforeMakeMain })`. Exact same silent loss: `‹from-W›` is gone from `Main`, `W`, and `V`, unlisted.

3. **Cross-version `restoreWorld` + Undo (two versions `Main` and `V`, using `restoreWorld`'s documented API):**
   - Start from `Main` (`b1: ‹b1›`). Fork `V` from `Main`. In `V`, edit `b1` to `‹from-V›`.
   - On `Main`, call `restoreWorld(storage, { version: "v", seq: vSeq })`: `Main` now holds `‹from-V›`, while `V.bases` is still `[]`.
   - On `V`, merge `Main` into `V`: `V.bases` becomes `[{ change, into: "v", seq }]` with base state `Main` (`‹from-V›`).
   - On `Main`, undo the restore (or restore `Main` to before it): `withoutBases(V, after, "main", now)` returns `null` (`takenBack === -1`).
   - On `V`, merge `Main` into `V`: `V` reverts to `‹b1›`. `‹from-V›` is silently lost from both `Main` and `V`, unlisted.

This breaks the Done when requirement *"Nothing is lost: after any merge in the tests, every text either side wrote since the base is in place or in a listed conflict"* and *"The base follows decision 4 ... a restore to a moment before a merge; and Use this version as Main"*.

## Finding 2: Important: Document History restoreMoment closes unanchored passages brought by a merge without dropping bases, silently losing passage text

Recommendation: fix now

Commit `249d094b` fixed `restoreWorld` (`app/src/undo/world.ts:89-96, 380-392`) so that when `readingsBack` closes a passage that existed in the restored moment, `restoreWorld` drops bases with `after: -1`. However, `restoreMoment` (`app/src/undo/undo.ts:1358-1444`, Document History's "Restore this text") calls the same `readingsBack` helper on `passage-branches:<doc>` (`undo.ts:1441-1444`) through `rewrite()` and never emits `dropBases` when a passage is closed.

Reproduced directly on real IndexedDB storage at `7f405676` (reachable from the UI via Document History -> "Restore this text"):

- Same setup as `merge.test.ts:611` (`"a restore that closes a passage leaves the other version its texts"`):
  - Start from `Main` (`d1` has `b1`, `b2`). Fork `V` from `Main`.
  - In `Main`, add passage `r1` (`‹other›`) on `b1`. In `V`, delete `b1`.
  - Merge `Main` into `V`: `V` now holds `‹other›` in `passage-branches:d1`. Record `afterMerge = sync.place()`.
  - In `V`, edit `b2` to `‹later›`.
  - In `V`, call `restoreMoment(storage, { document: "d1", entry: { device: afterMerge.device, seq: afterMerge.last } })`: `readingsBack` closes `r1` (removing `‹other›` even though it existed at `afterMerge`) without dropping `V`'s merge base.
  - Merge `V` into `Main`: relative to `V`'s base (which still has `r1`), `V` appears to have deleted `r1`, so `Main` deletes `r1` as well. `‹other›` is silently lost from both `Main` and `V`, unlisted.

When `restoreMoment` (`block === undefined`) closes a passage that was present in `older` (the restored moment's `passage-branches:<doc>`), it should drop bases into the active version (`{ kind: "dropBases", after: -1 }`), matching `restoreWorld`.

## Finding 3: Useful: Two minor loosenesses in merge-trial.ts's conflict tracking could hide conflict-list regressions after undoing a settlement or an earlier merge

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A1c5f0e53-c09c-4963-a8db-5e3bfa91bbf0%3Adelegate-task%3A7a0c9d88-13f0-4f27-903d-006f14643e30: Overtaken in worldcrafter-qmmy: the trial's conflict tracking was rewritten in rounds 3 and 4 and round 4's audit found no allowance left that hides a loss

Auditing the allowances in `app/src/undo/merge-trial.ts` found two small loosenesses in the trial oracle (neither hides a placed-prose loss, and probing `undoChange` of `settleConflict` on real storage confirmed no text loss in the app):

1. **Undoing a `settle` that took a text (`merge-trial.ts:441`):** `if (isEdit(root)) note(side, before, new Set())` does not exclude copies whose text is still present in `textsIn(now(side))` (unlike `joined` at line 375). When `side` undoes taking a listed text `‹X›`, `relisted` moves `‹X›` from `placed ‹X›` back to `listed ‹X›` (it was not cut), yet `note` adds `"placed ‹X›"` to `removed[side]`. In `checkMerge` (`!by.has("placed " + textOf(copy))`), that would excuse a subsequent merge silently dropping `listed ‹X›`. Similarly, `wrote[side].add(textOf(copy))` (line 512) stays set permanently even if the take is undone.
2. **Sticky `wentBack` for the re-dismissed conflict allowance (`merge-trial.ts:567`):** `const dismissed = wentBack ? endedAs("dismissed", against) : new Set()` uses run-global `wentBack = stats.undone > 0`. Once any unrelated merge was taken back earlier in a run, a regression that re-dismisses a reopened conflict without dropping a base since (like the `makeMain` conflict-base bug fixed in `20ed9d5d`) would be excused by this allowance for the remainder of the run.
