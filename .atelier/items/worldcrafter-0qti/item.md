---
schema: atelier.item
schema_version: 3
id: worldcrafter-0qti
title: Keep the conflict list right in the two cases the merge trial still fails on
status: changes_requested
mission: worldcrafter-mtnr
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A381ff07e-f53b-4441-9948-b2c383a9be56%3Adelegate-task%3A30dc82c6-ad79-4ba6-90dc-f7d6982c6738
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T14:11:29.939Z
---

## Goal

The merge trial passes on the two seeds worldcrafter-x09s's second review found, and the conflict list is right in both cases. Neither loses prose that was in place: one lists a dismissed text again, and one drops a listed copy.

- **Seed 210063** (`bun scripts/merge-trial.ts rule 210063 1 900 deletions`, 10 steps when reduced, and on IndexedDB too). A version brings a clashing change before any merge, dismisses the text that listed, and deletes the document. Merging it into another version lists the dismissed text again (`combineTexts` in `app/src/sync/combine/conflicts.ts`, about 264-273).
- **Seed 210132** (`bun scripts/merge-trial.ts rule 210132 1 900 deletions`, 34 steps when reduced; IndexedDB passes). A text that was dismissed and listed again after another version's restore is dropped by a third version's older `ended: "taken"` (`joinTexts`: `furthest(undefined, "taken")` is `"taken"`).

Review `2-ezwz` of worldcrafter-x09s has the steps.

## Ready for review

- [x] Each seed is diagnosed: a fault in the app, or the trial's check asking for more than `docs/rebuild/sync.md` ("Combining") says.
- [x] A fault in the app is fixed with a test that fails without the fix. If the fix is in `app/src/sync/combine/`, sync's trials run again as `docs/rebuild/sync.md` says, with the seeds in the Report.
- [x] Where the check was too strict, it is narrowed, and the Report says exactly what it now lets through. It excuses no text that was in place.
- [x] Both seeds pass, and a sweep of about 10 minutes with `deletions` and `dismissals` loses nothing.
- [x] `cd app && bun run check` passes.

## Scope

In: `app/src/undo/`, the merge trial, and `app/src/sync/combine/conflicts.ts` if the fault is there.

Two smaller findings of the same reviews can go with it if they are a few lines each: `worldcrafter-x09s/1-k14v.2` (the trial copies more than dismissals from `target.cut[0]` on redo) and `worldcrafter-x09s/2-ezwz.1` (`aroundChange` in `app/src/undo/bring.ts` misses an optional part another device removed when a record is deleted whole in a synced world).

This does not hold the mission's other items.

## Report

**Merging versions now keeps the conflict list right in both cases.** Both seeds showed faults in the app, not checks that asked too much. No check was loosened, and one excuse in the trial is gone.

**Seed 210063: a settled text came back.** A merge compares states. Of a document that a version deleted, it knows only what both began with. It took that for the text standing there last, concluded the version had settled it because it was in place, and listed it again. `combineTexts` now skips that in a merge of versions, when no change of the version wrote the text and the other version doesn't list it (`presumed`, worked out in `app/src/sync/combine/merge.ts`).

My first fix covered only a dismissed text. A fresh seed, 300163, then failed for one that was taken, written over and deleted with its page. The final fix covers both.

**Seed 210132: a listed text was dropped.** Main took a text and the version dismissed it. The merge kept "taken" in Main, while the state it set as the base said "dismissed". When the version listed the text again, Main's old "taken" looked like a newer decision and won. `joinTexts` now lets the listing win when the other side only differs in how it had settled the text. A text that was taken and still stands in place isn't listed beside itself.

**After round 1: a regression, fixed.** A second reader found that the rule for seed 210063 also took off a text that the other side still relied on. Both have a text in place and listed. One dismisses it and deletes the document, and the other then writes over it. The text was neither in place nor listed, in sync and in merges alike, where `master` lists it. Both cases reproduced. The rule now holds only for merges of versions, which compare states (`compared` in `Merging`), and only where the other no longer lists the text. The trials had not caught it: they count a dismissed text as one its writer gave up.

**What changes for sync.** Round 1's Report compared only counts and missed the regression above. Two things in `joinTexts` and `combineTexts` do change for sync:

- If one device has a text as taken and the other lists it again, where both last agreed that it was dismissed, it is now listed. Before, "taken" won.
- A text that was taken and still stands in place is not listed again beside itself.

The deletion rule no longer reaches sync. `docs/rebuild/sync.md` ("Conflicts") describes both changes, and its list of when a settled text returns holds as written.

**What changed in the trial's checks: only stricter**

- The excuse for a text "taken, then deleted with its page" (`takenThenDeleted`) is removed, as the app no longer lists those. The matching known limit in `docs/rebuild/history.md` now names sync only.
- A redo remembers only what was taken off the list, not what was cut from the page (`worldcrafter-x09s/1-k14v.2`).

**Also fixed:** `aroundChange` refuses to bring a deletion of a record that another device had taken an optional part from (`worldcrafter-x09s/2-ezwz.1`).

**Tests.** In `bring.test.ts`, a text dismissed, and one taken and written over, before its document is deleted, and the refused deletion. In `merge.test.ts`, a text listed again after both had settled it, and one that still stands in place. For the regression, one test in `stored.test.ts` (sync, on memory and IndexedDB) and one in `merge.test.ts` (versions); both fail on round 1's code. With the first version of the fixes taken out, the dismissed, listed-again and refused-deletion tests failed. The "taken" test was added after that and was not run without the fix; seed 300163 is what failed for it. The "still stands in place" test failed until its own fix was in.

**Sweep of merging versions** on the final code, two runs at a time. Nothing lost. Round 1's code also passed 2,100 seeds of the rule.

| Where | Seeds | Steps | Mix |
|---|---|---|---|
| rule | 500000 to 500499, 210000 to 210299, 300163 | 900 | deletions |
| rule | 520000 to 520199 | 900 | dismissals |
| rule | 530000 to 530149 | 900 | restores |
| rule | 510000 to 510149 | 900 | all |
| IndexedDB | 541000 to 541024 | 240 | deletions |

On IndexedDB, 210063 and 210132 passed at 900 steps on round 1's code and were not run again.

**Sync's trials** on the final code, 80 steps each, with and without deletions unless said:

| Where | Seeds | Result |
|---|---|---|
| rule | 1 to 20,000 | one failure, seed 18747 with deletions, which fails on `master` too |
| memory | 1 to 1,000 | none failed |
| IndexedDB | 1 to 200, without deletions | none failed |

The rule's seeds where a dismissed text returns are the same as on `master` (4 with deletions, 14 without).

**Not fixed: sync's seed 18747**, an older fault. `bun scripts/combine-trial.ts 18747 1 80 deletions` fails with "was listed for block:e2 of documents/d2", in 12 steps. I have not diagnosed it. It passes if `combineTexts` skips the second half of its loop for a dismissed text that its first `if` has just found nobody wants. An earlier version of this change had that line, and the rule's 20,000 seeds passed both ways with it. I left it out because it changes what `docs/rebuild/sync.md` ("Conflicts") says of a text settled because it stood in place. It is now worldcrafter-ujxv.

**Checks.** `cd app && bun run check` passes: types, lint and 6,121 tests. The headless-Chrome checks were not run, as no page changed.
