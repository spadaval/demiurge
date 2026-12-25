---
schema: atelier.review
schema_version: 3
round: 2
commit: 0495737ea927243bab785bbbcdffec37aaa1a1ad
reviewers:
- thread:delegated-task:command%3Amcp%3A381ff07e-f53b-4441-9948-b2c383a9be56%3Adelegate-task%3A6125f722-51e5-43bc-af67-8e0059898539
model: null
verdict: approve
created_at: 2026-12-25T13:40:32.079Z
---

## Summary

Reviewed the round 2 changes since `54681d32` (`a2c96272`, `a8738632`, `01dee884`, excluding the merge of `master` at `dec8b058`) on commit `0495737ea927243bab785bbbcdffec37aaa1a1ad`, together with the item's Report and `docs/rebuild/history.md`.

1. **Fix at the cause and regression proof (`app/src/undo/bring.ts`, `app/src/undo/bring.test.ts`):**
   - `originalOf` follows a brought change's `fromVersion`/`fromChange` link to load the original change from the version where it was made, computes `around` from that version's log (so `before` is the true pre-change state rather than what an intermediate bring wrote over), records the original version and change in `why` (flattening chains to one hop), and refuses bringing a copy back into its origin version (distinguishing "already here" vs "undone here, use Redo" via `undoState`).
   - Verified by temporarily reverting `app/src/undo/bring.ts` to `54681d32`: all three new sequences in `bring.test.ts` fail for the exact unlisted-loss / bring-back causes, and the updated `merge-trial.ts` catches the old `bring.ts` on `IndexedDB` seed `9` in 5 steps (`"a change came back to where it was made"`).
   - Verified Round 1 Finding 1 is fixed (`isOffered` now excludes undos of `world/` and `brought/` changes, covered by unit tests). Round 1 Findings 2 and 3 remain deferred as noted.
2. **Adversarial probes on real `IndexedDB` (`TRIAL_STORAGES.IndexedDB`):**
   - **3-hop chains (`v -> w -> x -> y`):** tested with clashing edits, agent runs (preserving `who: "agent"`, `why.session`, `fromVersion`/`fromChange`, `talkRecords`, and per-version independently dismissible `ai_segment`/agent prose marks), generation runs (preserving `who: "generation"`, `label`, and `why.request`), independent undo at hop 3 leaving later edits and other versions untouched, refusal back into `v`, idempotent direct bring from `v` into `y`, chains of brought undos, and `v -> w -> x` chain + merge + undo in `x` + merge back (`w` and `v` keep all prose).
   - **Original undone, archived, or absent:** bringing onward `w -> x` after the original was undone in `v` succeeds, lists clashes in `x`, and refuses bringing back into `v` with the Redo message (and switches to the "already here" message once redone in `v`). Archiving `v` still allows bringing onward `w -> x` (and direct bring from `v`) with full metadata and independent undo. An absent `fromVersion`, missing `fromChange` in the source's log, or empty `why` is refused cleanly with nothing written; a missing `fromChange` whose `fromVersion` is the open version is also refused cleanly with nothing written.
3. **Synced-world check in `aroundChange` (`app/src/undo/bring.ts:164-173`):**
   - Checking `parts.some(({ part, before }) => !same(held?.parts.get(part), before))` strictly adds refusals and never falsely refuses on a local log. Verified multi-entry turns with an intervening remote edit + local edit are refused. Found one remaining narrow hole for whole-record deletion (`after === null`) of a record whose optional part was omitted on another device (Finding 1, deferred; document prose is unaffected because `order` mismatches).
4. **Trial check (`app/src/undo/merge-trial.ts`) and runner test (`app/src/agent/runner.test.ts`):**
   - `merge-trial.ts` now records each original write/undo-of-edit in its own `wrote` map and holds every brought copy (including chains) to that original `{ side, before, after }`, removing the circular `loadAround` call in `stored.bring` and rejecting any bring back to `origin.side`. `checkBring` did not weaken any invariant.
   - `app/src/agent/runner.test.ts:272-282` replaces a racy `Bun.sleep(5)` with awaiting the first streamed `"delta"` event before `controller.abort()`, still verifying abort of an in-flight streaming call and `deltas === ["I was say"]`.
5. **Checks run on `0495737e`:**
   - `cd app && bun run types && bun run lint`: passed (`tsc --noEmit`, Biome checked 784 files).
   - Full `bun test` (two `src/` shards + `scripts/`): **6,114 pass, 0 fail** across 251 files (2,963 + 2,907 + 244).
   - `cd app && TMPDIR=/var/tmp bun run build && TMPDIR=/var/tmp bun run check:versions`: passed.
6. **Independent fresh-seed `merge-trial` sweep (1,370 runs, ~9.5 minutes across two shards):**
   - `rule` (900 steps each): `200000..200499` (`all`, 500/500 passed), `210000..210299` (`deletions`, 298/300 passed; seeds `210063` and `210132` recorded as deferred Findings 2 and 3 — neither loses in-place prose, and both pass on full 900-step `IndexedDB`), `220000..220199` (`restores`, 200/200 passed), `230000..230199` (`dismissals`, 200/200 passed).
   - `IndexedDB` (240 steps each): `240000..240079` (`all`, 80/80), `241000..241029` (`deletions`, 30/30), `242000..242029` (`restores`, 30/30), `243000..243029` (`dismissals`, 30/30) — 170/170 passed, nothing lost.

## Finding 1: Useful: `aroundChange` misses remotely-deleted optional parts when a record is deleted whole in a synced world

Recommendation: defer

In `app/src/undo/bring.ts:164-173`, `aroundChange` checks `(held?.at ?? null) !== before || parts.some(({ part, before }) => !same(held?.parts.get(part), before))`. When a `RecordChange` deletes a record whole (`after === null`), `parts` contains only the parts that existed on this device at deletion time. If another device previously removed an optional part of a `storyRecord`, `treeRecord`, or `passage_beats` anchor (where no `order` or list part changes), and this device then edited a different field (updating `at`) before deleting the record whole, every part in `parts` still matches `held.parts` even though `held.parts` retains the omitted part. `aroundChange` then builds a stale `around.before` containing that omitted part; bringing the deletion into a version whose other fields match this device's edit and which still holds the optional part deletes the record with `conflicts: []` instead of refusing. Document prose cannot hit this because deleting any block changes `order` (or `children:<segment>`), and required story fields are stored as `""` rather than omitted, so this is a narrow synced-world corner case. Checking `(after === null && (held?.parts.size ?? 0) !== parts.length)` in `aroundChange` closes it with no false refusals on local logs.

## Finding 2: Useful: A dismissed text from a pre-merge brought change is re-listed after deleting the document (`rule` `deletions` seed `210063`)

Recommendation: defer
Taken: worldcrafter-0qti by thread:delegated-task:command%3Amcp%3A1c5f0e53-c09c-4963-a8db-5e3bfa91bbf0%3Adelegate-task%3A7a0c9d88-13f0-4f27-903d-006f14643e30

Running `bun scripts/merge-trial.ts rule 210063 1 900 deletions` fails with `‹e2› is back, though it was gone or settled in both` (10 reduced steps; the isolated 10-step sequence reproduces the same re-listing on `IndexedDB`, while the full 900-step `IndexedDB` run passes). `C` brings a clashing change from `B` before any merge (listing `base`'s `‹e2›`), dismisses `‹e2›`, and then deletes `d2`. When `B` merges `C` into `B` (keeping `d2` for `B`'s edit `‹485›`), `remember(base, [changesBetween(base, C)])` records `base`'s `‹e2›` on `C`'s deleted `d2`, causing `combineTexts` (`app/src/sync/combine/conflicts.ts:264-273`) to treat `‹e2›` as dismissed while standing in place and re-list it. Nothing is lost and `d2/e2` keeps `‹485›` in place, so this is a rare repeated listing rather than data loss.

## Finding 3: Useful: Re-opened dismissed conflict listing dropped by another version's older `ended: "taken"` (`rule` `deletions` seed `210132`)

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A1c5f0e53-c09c-4963-a8db-5e3bfa91bbf0%3Adelegate-task%3A7a0c9d88-13f0-4f27-903d-006f14643e30: Taken into worldcrafter-0qti with 2-ezwz.2

Running `bun scripts/merge-trial.ts rule 210132 1 900 deletions` fails with `listed ‹723› is lost, and nobody took it out` (34 reduced steps; `IndexedDB` passes both the full 900-step run and the 34-step run). In `rule`, `S1` takes and overwrites `‹723›` (steps 807, 820) and later dismisses `‹723›` again (step 854); `S0` had merged `S1`'s `ended: "taken"` at step 822. After `S2` restores a document (putting `S1<->S2` bases in doubt), the final `merge(1, 2)` re-opens `‹723›` in `S1` from `S2`'s unsettled copy, and `merge(0, 1)` then resolves `joinTexts(base="dismissed", from=undefined, into="taken")` to `"taken"` using `S0`'s copy of `S1`'s earlier settlement. `checkMerge` rejects this because `S0`'s `spare ‹723›` came through `S1`. No in-place prose is lost (`‹723›` had already been explicitly overwritten and dismissed by `S1`'s writer), and the `joinTexts` rule in `app/src/sync/combine/conflicts.ts` is pre-existing.
