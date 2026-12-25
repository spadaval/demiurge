---
schema: atelier.item
schema_version: 3
id: worldcrafter-0qti
title: Keep the conflict list right in the two cases the merge trial still fails on
status: open
mission: worldcrafter-mtnr
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T14:11:29.939Z
---

## Goal

Taken from deferred finding worldcrafter-x09s/2-ezwz.2, in .atelier/items/worldcrafter-x09s/reviews/2-ezwz.md:

> Finding 2: Useful: A dismissed text from a pre-merge brought change is re-listed after deleting the document (`rule` `deletions` seed `210063`)
> Recommendation: defer
>
> Running `bun scripts/merge-trial.ts rule 210063 1 900 deletions` fails with `‹e2› is back, though it was gone or settled in both` (10 reduced steps; the isolated 10-step sequence reproduces the same re-listing on `IndexedDB`, while the full 900-step `IndexedDB` run passes). `C` brings a clashing change from `B` before any merge (listing `base`'s `‹e2›`), dismisses `‹e2›`, and then deletes `d2`. When `B` merges `C` into `B` (keeping `d2` for `B`'s edit `‹485›`), `remember(base, [changesBetween(base, C)])` records `base`'s `‹e2›` on `C`'s deleted `d2`, causing `combineTexts` (`app/src/sync/combine/conflicts.ts:264-273`) to treat `‹e2›` as dismissed while standing in place and re-list it. Nothing is lost and `d2/e2` keeps `‹485›` in place, so this is a rare repeated listing rather than data loss.

## Ready for review

## Scope
