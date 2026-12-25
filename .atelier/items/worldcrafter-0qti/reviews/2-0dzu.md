---
schema: atelier.review
schema_version: 3
round: 2
commit: 80116e541ffb488e84c0c6993e158ef9985f7a47
reviewers:
- thread:delegated-task:command%3Amcp%3A381ff07e-f53b-4441-9948-b2c383a9be56%3Adelegate-task%3Ad1764270-d6f1-477d-b08b-f93e6ae0c1a0
model: null
verdict: changes
created_at: 2026-12-25T15:37:52.794Z
---

## Summary

Reviewed round 2 (`git diff c01201af..80116e541ffb488e84c0c6993e158ef9985f7a47` and `git diff master...80116e541ffb488e84c0c6993e158ef9985f7a47`), the Report, `docs/rebuild/sync.md`, and `docs/rebuild/history.md`.

### What I checked and how

1. **Sync no longer reaches `presumed` (`compared: false`):**
   - Verified every caller of `rebase` and `mergeCluster` across `app/src/`. Sync paths (`app/src/sync/combine/stored.ts:321`, `app/src/sync/combine/model.ts:155`, `app/src/sync/combine/sync.test.ts:590`) omit the 4th argument so `compared` defaults to `false`; only version merges (`app/src/undo/merge.ts:127`), `bringChange` (`app/src/undo/bring.ts:124`, which strips conflicts via `plain()`), and the state-comparing test helper (`app/src/sync/combine/merge.test.ts:59`) pass `compared: true`.
   - Probed sync directly with a case that actually exercises `compared: false` (unlike the new `stored.test.ts` test, which passes even without `compared: false` because the other device never settled the text): devices A and B agree on `b1: "A"` and open conflict listing `"A"`; A takes `"A"` (leaving `block:b1` unchanged in `sources`) and deletes `d1`; B dismisses `"A"` (`isSettled(there)` is true) and writes `"over it"`. On `80116e54` (`compared: false`), `"A"` stays listed on both devices in both sync orders, matching `master`. Temporarily flipping `compared = true` in `rebase.ts` drops `"A"` from both devices.
2. **New regression tests fail on round 1 (`c01201af`):**
   - Checked out `c01201af`'s production files (`conflicts.ts`, `merge.ts`, `rebase.ts`, `undo/merge.ts`, `undo/bring.ts`) under `80116e54`'s tests and ran both new tests:
     - `src/sync/combine/stored.test.ts` (`"also if its document was deleted after that"`): failed on both `memory` and `IndexedDB` (expected `["documents/d1 block:b1", "A"]`, got only `[["documents/d1", "gone"]]`).
     - `src/undo/merge.test.ts` (`"a text that stood in place stays listed where the other relies on that, though its document was deleted"`): failed (expected `["d1 block:b1", "‹since›", "‹main›"]`, got only `[["d1", "there", "deleted"]]`).
3. **Merge-of-versions condition (`side.presumed && isSettled(text.ended) && (!theirs.has(key) || isSettled(there))`):**
   - Checked all 5 `(theirs.has(key), there)` cases. In 2-version merges, probed `take + delete` vs `open + overwrite` (both `v -> Main` and `Main -> v`), `dismiss + delete` vs `open + overwrite` (`Main -> v`), `ended: "gone"` in Main vs `dismiss/take + delete` in `v`, and base-in-doubt + `dismiss + delete` in `v`; all kept the open text listed.
   - However, in **3-version** topologies (`Main -> v -> w`), both branches of `(!theirs.has(key) || isSettled(there))` drop a text that `w`'s writer never settled and relied on being listed, where `master` keeps it listed (Finding 1, `fix now`).
4. **Docs and Report vs code:**
   - `docs/rebuild/sync.md` ("Combining", "Conflicts") and `docs/rebuild/history.md` match the code.
   - Minor note on the Report's "What changes for sync" bullet 1: `joinTexts` (`isSettled(old) && isSettled(there.ended) !== isSettled(here.ended)`) also changes the symmetric case where both last agreed `"taken"`, one changed to `"dismissed"`, and the other listed it again (before `"dismissed"` won; now it is listed). `docs/rebuild/sync.md` ("Conflicts") already covers both.
5. **Checks, target seeds, and independent sweeps on `80116e54`:**
   - `cd app && bun run check`: passed (`tsc --noEmit`, Biome on 784 files, **6,121 pass, 0 fail** across 251 test files).
   - Target seeds: `merge-trial` `rule` `210063`, `210132`, `300163` (900 steps, `deletions`) and `IndexedDB` `210063`, `210132` (900 steps, `deletions`) all passed with nothing lost.
   - Fresh independent sweeps (outside the Report's ranges):
     - `merge-trial` `rule` (900 steps each, 600 runs): `600000..600249` (`deletions`), `620000..620149` (`dismissals`), `630000..630099` (`restores`), `610000..610099` (`all`) — all passed, nothing lost.
     - `merge-trial` `IndexedDB` `641000..641024` (25 runs, 240 steps, `deletions`) — passed, nothing lost.
     - `combine-trial` `30001..35000` (5,000 runs `deletions`, 2 returned; 5,000 runs normal, 0 returned; 80 steps) — all passed, nothing lost.
     - `sync-trial` `memory` `2001..2200` (200 runs, 80 steps, `deletions`) and `IndexedDB` `301..325` (25 runs, 80 steps, `deletions`) — all passed, nothing lost.

## Finding 1: Important: In a three-version merge chain, `presumed` drops a text that a third version's writer never settled, where `master` keeps it listed

Recommendation: fix now

In `app/src/sync/combine/conflicts.ts:292-294`, `combineTexts` skips re-listing a settled text on a deleted record whenever `(!theirs.has(key) || isSettled(there))` holds for the other version of the *current* merge. That checks only whether that one version relies on the list, not whether a third version started from the deleting version (`w`, a child of `v`) still relies on it. When `Main` merges into `v`, `presumed` keeps `text` settled (`"dismissed"` or `"taken"`) in `v` while restoring the document with `Main`'s new text (`b1: ‹since›`). Because `v` no longer says the settled text (`!has(v.says, text)`), the subsequent merge between `v` and `w` (in either direction) lets `v`'s settlement override `w`'s open listing, leaving the text neither in place nor listed where `master` keeps it listed.

Both branches of `(!theirs.has(key) || isSettled(there))` reproduce this cleanly with pure merges (and also with `bringChange` + undo):

1. **Dismissed in place + `!theirs.has(key)`:**
   - Start `Main` (`b1: ‹b1›`) and fork `v` from `Main`.
   - `v` writes `b1: ‹v0›`, forks `w` from `v`, writes `b1: ‹b1›`; `w` writes `b1: ‹w1›`.
   - Merge `w -> v`, `v` writes `b1: ‹b1›`, merge `v -> w`. Both `v` and `w` now have `b1: ‹b1›` in place and `[["d1 block:b1", "‹b1›", "‹b1›"]]` open; `Main` still has `b1: ‹b1›` with no conflict.
   - `v` dismisses `‹b1›` (because it stands in place) and deletes `d1`.
   - `Main` writes `b1: ‹since›` and merges `Main -> v`.
   - `w` (never settled `‹b1›`, relying on the list) writes `b1: ‹w_since›`.
   - Merge `w -> v` or `v -> w`:
     - On `master`: `‹b1›` stays listed in both directions (`["d1 block:b1", "‹w_since›", "‹b1›", "‹since›"]` for `w -> v`; `["d1 block:b1", "‹since›", "‹b1›", "‹w_since›"]` for `v -> w`).
     - On `80116e54`: `‹b1›` is gone in both directions (`["d1 block:b1", "‹w_since›", "‹since›"]` for `w -> v`; `["d1 block:b1", "‹since›", "‹w_since›"]` for `v -> w`).
   - (The same failure also occurs without `v0`/`w1`: `Main` writes `older` then `turn`, `v` brings `turn` and undoes bringing it, forks `w`, then follows the same last 4 steps.)

2. **Taken + `isSettled(there)`:**
   - Setup as in `merge.test.ts:898-908` so `Main` and `v` both have `b1: ‹main›` in place and `[["d1 block:b1", "‹main›", "‹main›"]]` open; fork `w` from `v`.
   - `v` takes `‹main›` (`settle("v", true)`) and deletes `d1`.
   - `Main` dismisses `‹main›` (`settle(MAIN, false)`), writes `b1: ‹since›`, and merges `Main -> v`.
   - `w` (never settled `‹main›`) writes `b1: ‹w_since›`.
   - Merge `w -> v` or `v -> w`:
     - On `master`: `‹main›` stays listed in both directions (`["d1 block:b1", "‹w_since›", "‹main›", "‹since›"]` / `["d1 block:b1", "‹since›", "‹main›", "‹w_since›"]`).
     - On `80116e54`: `‹main›` is gone in both directions (`["d1 block:b1", "‹w_since›", "‹since›"]` / `["d1 block:b1", "‹since›", "‹w_since›"]`).

Note on why state comparison alone hits this wall: in case 1, at the `Main -> v` merge, the three states `(base, Main, v)` are identical to Seed 210063 (`app/src/undo/bring.test.ts:289-303`) — `base` has `b1: ‹b1›` with no conflict, `Main` has `b1: ‹since›` with no conflict, and `v` has `d1` deleted with `‹b1›` marked `"dismissed"`. Distinguishing "dismissed/taken while standing in place before deleting `d1`" from "dismissed while `‹turn›` stood in place (Seed 210063) or taken, overwritten, and deleted (Seed 300163)" requires information not present in the three live states alone (for example, what `d1` held when `v` deleted it from `v`'s log, or marking at settle time whether the text stood in place).
