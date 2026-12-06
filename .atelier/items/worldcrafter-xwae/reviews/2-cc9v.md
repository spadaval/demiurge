---
schema: atelier.review
schema_version: 3
round: 2
commit: b8d681db9d48628a5da410c873aff32767ec3231
reviewers:
- thread:delegated-task:command%3Amcp%3Ad0fb8f3e-4412-4c9f-ad02-e1a88384d8d6%3Adelegate-task%3A76ddf73b-2947-4db3-add7-298020098650
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T17:34:18.332593685Z
---

## Summary

Reviewed `git diff a6ba875424eaff8faa2b5bcccf42e92ca7fb0d42 b8d681db9d48628a5da410c873aff32767ec3231`, the carried finding, the new title-field path and bible subscription, and the workspace/session save and recovery behavior they call. The earlier round's size assessment and untouched requirements stand.

`cd app && bun run check` passes: TypeScript, Biome and all 1,804 tests. The new app regression exercises naming through the actual title field, reloads the scene and document, checks `refLabel`, and renames through the bible in the other direction. The demo test's missing `allLayers` option is fixed.

Independently exercised the actual app services over fault-injected memory storage. A temporary document-save failure followed by `workspace.flushAll()` leaves the document named `The storm` and its scene named `Untitled`; a successful document save followed by a failed story batch does the same. In both cases storage is healthy again, a bible refresh does not reconcile the names, the session reports `saved`, `bible.error` is null and `workspace.hasUnsavedChanges()` is false. These cases are not covered by the new regression. I did not drive a browser or rerun the layer measurement, whose implementation was unchanged in this round.

## Finding 1: Important: Naming a new scene leaves its bible title as Untitled
Recommendation: fix now
Was: 1-okp5.1
Response: fixed in 06701c8ef14b398eaf70f8782d7b85a9d576f514
Now: fixed

The normal title-field path now calls `manuscript.renameDocument`, which updates the linked scene after the document save. The passing app regression verifies persisted titles and the reference label in both rename directions. Finding 2 covers the remaining failure-recovery problem in this new implementation.

## Finding 2: Important: A recovered title save leaves the linked scene permanently named Untitled

Recommendation: fix now

`app/src/app/manuscript.ts:186-202` makes the scene update a one-time continuation of `workspace.commands.renameDocument`. If the document save fails through the connection's immediate retry, that command returns `unsaved` while its session keeps the new title and later saves it automatically. The continuation never runs when that later save succeeds. If the document save succeeds but the subsequent story batch fails, the document is already persisted and the scene update is likewise abandoned. `TitleField` discards the returned error at `app/src/app/pages.tsx:113`, so this second case never even shows a failed save. The bible subscription only reacts to changed scene titles and cannot repair either mismatch.

Reproduced both cases with a freshly created real-world scene and `services.manuscript.renameDocument(documentId, "The storm")`: refuse document saves, or only story-record batches, until the rename returns; restore storage, run `workspace.flushAll()` and `services.bible.refresh()`, then reload both records. Both finish with document title `The storm`, scene title `Untitled`, session status `saved`, no bible error and no unsaved changes. Reopening preserves the mismatched stored names. This leaves the rail/title field disagreeing with inspector, references and agent context after the app has reported recovery.

Make a linked rename remain recoverable until both stored names agree, and surface a failure while it remains incomplete. Preserve the document session's existing save recovery and single-writer behavior. Add regressions that fail each write in turn, recover storage without another manual rename, and verify the persisted scene/document titles and final save/error state.
