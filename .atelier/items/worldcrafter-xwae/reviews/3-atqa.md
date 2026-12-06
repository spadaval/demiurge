---
schema: atelier.review
schema_version: 3
round: 3
commit: dba128282e19949dc91f418c2dc5dbd4c33ebe94
reviewers:
- thread:delegated-task:command%3Amcp%3Af5aa3aac-9a70-4925-b0d1-18ff474523a1%3Adelegate-task%3Ac4d5c1ff-2a9c-4c08-a830-ff8a64ba36d7
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T17:42:14.263001942Z
---

## Summary

Reviewed `git diff b8d681db9d48628a5da410c873aff32767ec3231 dba128282e19949dc91f418c2dc5dbd4c33ebe94`, the carried finding, the new name synchronizer and error display, and the bible/workspace/session queues they use. The earlier rounds' size assessment and untouched requirements stand.

`cd app && bun run check` passes: TypeScript, Biome and all 1,807 tests. The added app regressions cover a failed document save that later succeeds, a failed bible write that is displayed and retried, and reconciliation on opening. These fix the carried finding in the cases it reported.

Independently exercised the actual app services over memory storage with one story-record batch held behind a promise. A second document title can save while the first title's bible write is pending; releasing that write makes the synchronizer replace the newer title with the older one. Both stored records and the live session end with the older title, status `saved`, no name problem and no unsaved changes. No storage operation failed. I did not drive a browser or rerun the layer measurement, whose implementation did not change in this round.

## Finding 1: Important: A recovered title save leaves the linked scene permanently named Untitled
Recommendation: fix now
Was: 2-cc9v.2
Response: fixed in d1cf4a90b62fe6c7970151e6e76b784514be4262
Now: fixed

The document-summary subscription now observes successful retries, and a failed scene update remains owed until another save or bible read retries it. The error store is rendered under the title. The passing regressions verify both persisted names after recovery and that the displayed error clears. Finding 2 covers a separate ordering problem introduced by this synchronizer.

## Finding 2: Important: An older scene-name write silently replaces a newer saved title

Recommendation: fix now

`app/src/app/scene-names.ts:66-73` treats every changed bible scene title as an independent bible rename, including the synchronizer's own older `updateScene`. Meanwhile `once()` captures a document title before awaiting `bible.execute` at lines 84-95, then unconditionally removes that document from `owed` at line 97, even if another title saved during the write. When the earlier bible write is read back, the subscription deletes the newer debt and calls `workspace.commands.renameDocument` with the earlier title. This overwrites the newer title that was already saved successfully.

Reproduced through `createAppServices` in a fresh real world:

1. Create a scene through `services.manuscript.createScene()`.
2. Hold the next storage batch containing a `saveStoryRecord` behind a promise, without failing it.
3. Start `services.manuscript.renameDocument(documentId, "First title")` and wait until its story batch is held.
4. Start `services.manuscript.renameDocument(documentId, "Second title")` and wait until the workspace summary and stored document both show `Second title`.
5. Release the first story batch, await both rename calls, refresh the manuscript, flush the workspace and refresh again.

The document, scene and session all finish named `First title`; the session reports `saved`, `nameProblems` is empty and `hasUnsavedChanges()` is false. This can happen when the writer renames again while a bible write is slow, and loses an acknowledged saved edit.

Distinguish the synchronizer's own writes from a new rename made through the bible, and retain a newer document title until that version has reached the scene. Add a regression with a held story batch and two overlapping renames that proves the latest title remains in both persisted records and the session. Preserve the failure recovery covered by Finding 1.
