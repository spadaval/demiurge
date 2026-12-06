---
schema: atelier.review
schema_version: 3
round: 1
commit: 8fba78d60169e2f74f8dab4ad2397d21e1bbe499
reviewers:
- thread:delegated-task:command%3Amcp%3Adda19d15-4f76-41ea-8691-246419e043a3%3Adelegate-task%3A329b0031-d0a8-41ae-b2e8-51e379b34748
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T19:06:37.067930085Z
---

## Summary

Reviewed `master...8fba78d60169e2f74f8dab4ad2397d21e1bbe499` against every Done when line, including the routes and pane integration, retained model fields, connection request and error classification, prompt defaults and new-session wiring, starter-record predicate, world-file service, storage adapter changes and tests. Read the Settings specification in `DESIGN.md` and the mission's import restriction. Ran `cd app && bun run check`: typecheck and lint passed, and all 1,954 tests passed. `git diff --check` passed. Ran additional in-memory reproductions through the app's services on both memory and IndexedDB storage for the two findings below.

Complexity: high. This adds a Settings sheet and two workflows, and extends the restore contract across both adapters and their wrappers.

Value: high. A named home for model setup, defaults and portable world files is required by the mission outcome.

Risk of merging it: high. The new file actions can silently omit current prose or overwrite records after a stale emptiness check.

The value warrants this change, including replacing starter records during import. No Done when line warrants shrinking. The route, section order, model form, connection path, defaults wiring and ordinary file cases are covered and pass. The report correctly discloses that saving still requires a Save button, rather than the blur-save form described in `DESIGN.md`; that existing model-form behavior is not the reason for this verdict. I did not inspect the layout in a browser, test a real model provider, or deploy the Worker. The proxy tests exercise the Worker in process.

## Finding 1: Critical: import can overwrite work after checking a stale empty world
Recommendation: fix now

The Done when line beginning **World File → Import JSON…** requires import into a world holding nothing the writer made, in one atomic step, and no changes when it has content. `app/src/storage/world-file.ts:129-150` checks a `dump()` snapshot and then calls `restore()` in a separate transaction. The new restore option deletes and replaces story records without checking whether they changed after that snapshot. A read-only-tab guard does not exclude writers in the same tab, and each Settings sheet has its own busy flag.

I reproduced this without injecting any storage failure or changing the adapter: prepare a fresh world, export two worlds A and B with distinct documents and premises, then call `Promise.all([worldFile.import(fileA), worldFile.import(fileB)])`. On both memory and IndexedDB, both imports report success. The final dump contains the documents from both files and only B's premise. It equals neither file, and the second import overwrites the first import's work instead of refusing. A queued ordinary story write between the same two transactions has the same exposure. The report's acknowledged gap is therefore a reachable violation, not merely a theoretical concern.

Move the replaceability check into the same storage transaction as removal and restore, or add a transactionally checked precondition that refuses if the checked world changed. Coordinate the app operation as well so a reload cannot race pending writers. Add adapter coverage for simultaneous imports and an intervening story write: one import may succeed, the later operation must observe that work and refuse, and a refusal must leave all records unchanged. This needs another review because the storage transaction contract is part of the fix.

## Finding 2: Important: Export as JSON silently leaves out prose waiting for autosave
Recommendation: fix now

`app/src/app/world-file.ts:56-60` exports the persisted storage directly. The service created in `app/src/app/services.ts:94-100` has no connection to the workspace's pending document saves. Normal document edits wait 600 ms before autosaving, and an open document keeps its session when Settings becomes active. With Settings beside a scene, clicking Export immediately after typing can therefore download the previous prose while reporting that the whole world was exported. Failed or blocked saves make the gap last indefinitely.

I reproduced this through `createAppServices` on both adapters, using the workspace's injected scheduler to hold the ordinary debounce: create a document, insert `Latest prose` through `session.editor.tf.insertText`, await the editor's change notification, then call `services.worldFile.export()`. `workspace.hasUnsavedChanges()` is true and the editor contains the text, but the successful export's document is still an empty paragraph. After `workspace.flushAll()`, the export contains the text. The current export test uses only records already written to storage, so its round trip cannot detect this.

Before taking the export dump, flush the open document sessions and check that no unsaved changes remain. If a session cannot save, report that failure instead of presenting a stale file as a successful whole-world export. Add an app-service test that holds the debounce and verifies the downloaded records include the latest prose, plus a failed-save case that cannot report success.
