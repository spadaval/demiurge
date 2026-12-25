---
schema: atelier.item
schema_version: 3
id: worldcrafter-ujxv
title: Find why sync's combine trial loses a listed text at seed 18747 with deletions
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T15:02:03.226Z
---

## Goal

Sync's own trial of the combining rule fails at one seed in 20,000, and nobody has diagnosed it. `cd app && bun scripts/combine-trial.ts 18747 1 80 deletions` stops with "was listed for block:e2 of documents/d2", in 12 steps when reduced. It fails on `master` at `e83b5efa`, before and after worldcrafter-0qti. It is a listed text going off the list between devices, which the prototype bar for sync counts as lost text until shown otherwise.

worldcrafter-0qti's implementer found it while rerunning sync's trials, and that item's Report has what is known: the seed passes if `combineTexts` in `app/src/sync/combine/conflicts.ts` skips the second half of its loop for a dismissed text that its first `if` has just found nobody wants, and the rule's 20,000 seeds pass both ways with that line. It was left out because it changes what `docs/rebuild/sync.md` ("Conflicts") says of a text settled because it stood in place.

## Ready for review

- [ ] The seed is diagnosed: what the writer did on each device, and whether a text they never settled is lost or the trial's check asks too much.
- [ ] A fault in the rule is fixed with a test that fails without the fix, and `docs/rebuild/sync.md` says what the rule now does. A check that was too strict is narrowed, and the Report says what it lets through.
- [ ] Sync's trials run as `docs/rebuild/sync.md` ("Combining") says, deletions included, and the merge trial (`bun scripts/merge-trial.ts`) for about 10 minutes, since the merge of two versions uses the same rule. Seeds are in the Report.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/src/sync/combine/` and its trials. It belongs with mission worldcrafter-ezlm's work on sync; it was filed by the lead of worldcrafter-mtnr, which only found it.
