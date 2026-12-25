---
schema: atelier.item
schema_version: 3
id: worldcrafter-0qti
title: Keep the conflict list right in the two cases the merge trial still fails on
status: building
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

- [ ] Each seed is diagnosed: a fault in the app, or the trial's check asking for more than `docs/rebuild/sync.md` ("Combining") says.
- [ ] A fault in the app is fixed with a test that fails without the fix. If the fix is in `app/src/sync/combine/`, sync's trials run again as `docs/rebuild/sync.md` says, with the seeds in the Report.
- [ ] Where the check was too strict, it is narrowed, and the Report says exactly what it now lets through. It excuses no text that was in place.
- [ ] Both seeds pass, and a sweep of about 10 minutes with `deletions` and `dismissals` loses nothing.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/src/undo/`, the merge trial, and `app/src/sync/combine/conflicts.ts` if the fault is there.

Two smaller findings of the same reviews can go with it if they are a few lines each: `worldcrafter-x09s/1-k14v.2` (the trial copies more than dismissals from `target.cut[0]` on redo) and `worldcrafter-x09s/2-ezwz.1` (`aroundChange` in `app/src/undo/bring.ts` misses an optional part another device removed when a record is deleted whole in a synced world).

This does not hold the mission's other items.
