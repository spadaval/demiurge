---
schema: atelier.item
schema_version: 3
id: worldcrafter-ouwz
title: Don't restore an annotation whose document is gone when undoing its deletion
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T11:58:06.391Z
---

## Goal

Taken from deferred finding worldcrafter-cphx/1-66wg.6, in .atelier/items/worldcrafter-cphx/reviews/1-66wg.md:

> Finding 6: Useful: Undoing deletion of an annotation after its document was deleted restores an orphaned annotation
> Recommendation: defer
>
> `readWorld` and `uses` (`app/src/undo/undo.ts:346-350, 461-467`) check whether the target document still exists for `worldEntries`, but not for `annotations`. If a change deleted an annotation (e.g. `passage-beats:d`) and a later change deleted document `d`, undoing the first change writes `passage-beats:d` back into storage for the deleted document instead of holding it back with `reason: "missing"` (reproduced). Low impact since orphaned annotations do not prevent loading the world, so safe to defer.

## Ready for review

- [ ] Undoing the deletion of an annotation whose document no longer exists leaves the annotation deleted and lists it as stayed, with a test on memory and IndexedDB.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/src/undo/`. Out: undoing the document's own deletion.
