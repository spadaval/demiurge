---
schema: atelier.item
schema_version: 3
id: worldcrafter-dbrn
title: Keep the older text when a deleted record's ID is used again while another device undoes the deletion
status: open
mission: worldcrafter-ezlm
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T12:44:54.387Z
---

## Goal

When a record is deleted, one device undoes that deletion, and another makes a new record under the same ID before they sync, the older text can be gone from both the world and the list of conflicts. Nobody is told. Only History still has it.

The co-author picks short IDs (`mara`, `tide`), so an ID is used again whenever it deletes a record and later writes one of that name. The fault isn't tied to a kind. It was found with `rule` records and is the same with `fact` records.

To see it, make a step for `app/src/sync/combine/trial-steps.ts` that writes a `fact` under one of two fixed IDs: it makes the fact when it isn't there, deletes it one time in six, and otherwise changes its text. Run it with `editScene`, `premise` and `restore`, 80 steps a seed. Of seeds 1 to 2,200, four failed: 717, 1062, 1265 and 1841. The shortest is about eight steps. The steps there now never use an ID twice, so no sweep finds it.

## Ready for review

- [ ] A step that uses IDs again is in the sync trials, and fails before the fix.
- [ ] The older text is in place or listed as a conflict afterwards, with a test of the shortest case.
- [ ] `bun scripts/trial-sweep.ts` finds no new failure in the ordinary, `deletions`, `beats` and `rules` runs.

## Scope

In: `app/src/sync/combine/` and its trials.
Out: how IDs are chosen.
