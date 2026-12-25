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
- [x] Seed 210132 passes; seed 210063 is a known limit, a repeated listing, recorded in `docs/rebuild/history.md`. A sweep of about 10 minutes with `deletions` and `dismissals` loses nothing.
  - The mission's lead changed this line on 2026-12-25, after round 2. It said that both seeds pass. The rule that fixed 210063 could take a text off the list that another version still relied on, and a repeated listing is the lesser harm.
- [x] `cd app && bun run check` passes.

## Scope

In: `app/src/undo/`, the merge trial, and `app/src/sync/combine/conflicts.ts` if the fault is there.

Two smaller findings of the same reviews can go with it if they are a few lines each: `worldcrafter-x09s/1-k14v.2` (the trial copies more than dismissals from `target.cut[0]` on redo) and `worldcrafter-x09s/2-ezwz.1` (`aroundChange` in `app/src/undo/bring.ts` misses an optional part another device removed when a record is deleted whole in a synced world).

This does not hold the mission's other items.

## Report

**A text that one version lists again is no longer dropped by another's older "taken" (seed 210132). Seed 210063, a settled text offered once more, stays as a known limit.** Two rules from earlier rounds that could take a text off the list are out again.

**Seed 210132: a fault in the app, fixed.** Main took a text and the version dismissed it. The merge kept "taken" in Main, while the state it set as the base said "dismissed". When the version listed the text again, Main's old "taken" looked like a newer decision and won. `joinTexts` now lets the listing win when the other side only differs in how it had settled the text.

**Seed 210063: a known limit.** A merge compares states. Of a document that a version deleted, it knows only what both began with, and takes that for what stood there last. So a text settled before the deletion can be listed once more. Rounds 1 and 2 had a rule against that (`presumed`). Round 1's could drop a text the other side still listed. Round 2's could drop one a third version still listed, because the three states of that merge are the same as in seed 210063. No rule over those states can tell them apart, so the rule and all that served it are gone. A deleted document's texts are handled as on `master`. `docs/rebuild/history.md` ("Known limits") says so.

**Also taken out: "a taken text that still stands in place isn't listed beside itself".** It didn't depend on `presumed`, but could lose a listing in the same way. Main takes a text, which stands there, and the version lists it again. If Main then wrote over it, the text went off the list in both. A new test shows it on round 2's code. Without this rule such a text can be listed beside itself in Main, which was a known limit before.

**What stays**

- The `joinTexts` change, the only one left in `app/src/sync/combine/`.
- `aroundChange` refuses to bring a deletion of a record that another device had taken an optional part from (`worldcrafter-x09s/2-ezwz.1`).
- In the trial, a redo remembers only what was taken off the list, not what was cut from the page (`worldcrafter-x09s/1-k14v.2`).

**What changes for sync.** Where both devices last agreed that a text was settled, one lists it again and the other only changes how it was settled (taken or dismissed), it is now listed. Before, the settling won. This only ever lists more. `docs/rebuild/sync.md` ("Conflicts") says it.

**What the trial's check lets through** (`offeredAgain` in `merge-trial.ts`, in place of `takenThenDeleted`). It excuses only the failure "is back, though it was gone or settled in both", and only for a text that:

- one of the two sides had marked as taken or dismissed,
- in a conflict about a part of a record that this side has since deleted whole,
- where the base has that same text in that same part,
- and that the merge lists as open in that same conflict and puts in place nowhere.

It is wider than `master`'s allowance in two ways: dismissed texts count as well as taken ones, and the other side may lack the record too (seed 300163). It is narrower in the last two points, which `master` didn't ask. It excuses no text that was in place and no text going off the list: the checks for those are unchanged. If a version deletes only a paragraph and not the document, the same repeated listing can happen, and the check doesn't excuse it. No seed here met that.

**Tests**

- The review's two cases with three versions, each merged both ways, in `merge.test.ts`. All four fail on round 2's code (`80116e54`) and pass on `master`'s.
- Round 2's two regression tests, in `stored.test.ts` (memory and IndexedDB) and `merge.test.ts`. They fail on round 1's code (`c01201af`).
- A text listed again after both had settled it, which fails on `master`'s code, and the same where Main then writes over it, which fails on round 2's.
- The refused deletion, in `bring.test.ts`.
- The two tests that expected seed 210063's text to stay off the list are removed.

**A possible later item.** Seed 210063 could be fixed safely with something the states don't have: what the document held when the version deleted it, which that version's log has, or a mark made on settling that says whether the text stood in place then. Not built.

**Sweep of merging versions** on the final code, two runs at a time. Nothing lost.

| Where | Seeds | Steps | Mix |
|---|---|---|---|
| rule | 800000 to 800499, 210000 to 210299, 300000 to 300199 | 900 | deletions |
| rule | 820000 to 820199 | 900 | dismissals |
| rule | 830000 to 830149 | 900 | restores |
| rule | 810000 to 810149 | 900 | all |
| IndexedDB | 210063, 210132 | 900 | deletions |
| IndexedDB | 841000 to 841024 | 240 | deletions |

These sweeps also passed with the faults of rounds 1 and 2, on other seeds. The trial counts a dismissed text as given up, so the tests above are what guards against that.

**Sync's trials** on the final code, 80 steps each, with and without deletions unless said:

| Where | Seeds | Result |
|---|---|---|
| rule | 1 to 20,000 | one failure, seed 18747 with deletions, which fails on `master` too (worldcrafter-ujxv) |
| memory | 1 to 1,000 | none failed |
| IndexedDB | 1 to 200, without deletions | none failed |

The rule's seeds where a dismissed text returns are the same as on `master` (4 with deletions, 14 without).

**Checks.** `cd app && bun run check` passes: types, lint and 6,123 tests. The headless-Chrome checks were not run, as no page changed.

### Responses

- 2-0dzu.1: fixed in 18aee0500dee39da722a85f80dcb4c36e45eeec9
