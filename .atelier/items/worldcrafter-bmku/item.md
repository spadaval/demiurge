---
schema: atelier.item
schema_version: 3
id: worldcrafter-bmku
title: Check whether retrying a split generation save still writes the writer's part twice
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T11:58:08.505Z
---

## Goal

Taken from deferred finding worldcrafter-psh6/1-woje.3, in .atelier/items/worldcrafter-psh6/reviews/1-woje.md:

> Finding 3: Useful: Retrying a split generation save writes the writer's part a second time
> Recommendation: defer
>
> While a generation streams, `writeStep` in `document-session.ts` can commit the writer's document first and the generating segment in a second transaction. If the second fails, the step stays queued. Retry always saves the writer's document again (`updatedAt` moves), so the log gains another command or typing entry for the same words, then retries the generation write.
>
> The implementer already named this split. IndexedDB failures mid-save are rare, the retry does keep going, and a time-only extra entry is not listed as a change (`subjectsOf` skips parts-empty edits). Fix it when undo has to walk these entries.

worldcrafter-m1ro changed this path afterwards (commit c004cfff, `settling` in `app/src/workspace/document-session.ts`), and a reviewer's probe then saw no doubled save after a failed save and retry. So first reproduce the finding on master; if it no longer happens, add the test that proves it and close.

## Ready for review

- [ ] A test fails a generation's split save between its two parts and retries it. The change log holds the writer's part once.
- [ ] If the test fails on master, the cause is fixed.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/src/workspace/document-session.ts` and its tests.
