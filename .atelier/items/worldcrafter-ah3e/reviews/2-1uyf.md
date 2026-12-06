---
schema: atelier.review
schema_version: 3
round: 2
commit: 2b64d5794e710939616f50e6969597c6b7d6a7ca
reviewers:
- thread:delegated-task:command%3Amcp%3Aea135678-541b-4488-8b17-c3350fa61c67%3Adelegate-task%3A90a62271-ee90-4d73-9ce7-c7be94279ead
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T19:16:42.271066255Z
---

## Summary

Reviewed `8fba78d60169e2f74f8dab4ad2397d21e1bbe499..2b64d5794e710939616f50e6969597c6b7d6a7ca` and the two carried findings. Checked the new restore precondition and transaction boundaries in both adapters, error propagation through connected storage, the workspace flush and unsaved-change check, the app-service wiring and error messages, and the added regression coverage. Ran `cd app && bun run check`: typecheck and lint passed, and all 1,964 tests passed. `git diff --check` passed. Ran additional reproductions through `createAppServices` over both memory and fake IndexedDB, with an injected reload callback, to test a story command overlapping import.

The restore transaction now correctly refuses a second import or a write that commits first, and export now flushes open documents and refuses an unsuccessful save. Import still does not coordinate with the app's read-modify-write story commands, as Finding 1 originally required. The new tests cover direct writes and competing restores, but do not cover this remaining case. I did not re-review unchanged requirements or the change's size, inspect a browser, test a real provider, or deploy the Worker.

## Finding 1: Critical: import can overwrite work after checking a stale empty world
Recommendation: fix now
Was: 1-ui9u.1
Response: fixed in 267f3d341533be63a2e34061963a7b89052fc3f5
Now: kept

The check inside `StorageAdapter.restore` fixes the stale emptiness snapshot, but the original finding also required coordinating import with pending app writers. `app/src/app/world-file.ts:90-99` only waits for document-session saves. It bypasses the story command queue (`app/src/story/store.ts:397-520`), where a command first loads the story and later reads and writes its replacement records. An empty-world read can therefore precede the restore, while that command's later save runs after it and removes imported records absent from its earlier story.

I reproduced this through the actual app services without delaying operations or injecting a failure: export a source with premise `Imported premise` and a folder `incoming-folder`; prepare a new target through `createAppServices`; then start `services.worldFile.import(file)` and `services.bible.execute({ type: "addFolder", id: "writer-folder", name: "Writer folder", parentId: null })` together and await both. On both adapters both report success, reload is requested once, and the final story has an empty premise and no `incoming-folder`. The writer's folder remains. The command's returned `before` confirms it read the empty premise. With memory storage the destructive batch completes before the reload callback; with fake IndexedDB the callback races the pending command, which subsequently commits. The injected callback lets those pending writes settle; browser navigation itself was not tested.

This still violates the **World File → Import JSON…** Done when line: a successful import can lose the file's records, and reload races an app operation instead of establishing the imported world. Coordinate import with complete story commands, including their reads, rather than only storage transactions or document flushes. Pending writer work must finish before the eligibility check, or be safely refused while import owns the world through reload. Add an app-service regression for this overlap on both adapters, including the final records and reload behavior. The fix still needs review because it changes coordination between app writers and import.

## Finding 2: Important: Export as JSON silently leaves out prose waiting for autosave
Recommendation: fix now
Was: 1-ui9u.2
Response: fixed in 267f3d341533be63a2e34061963a7b89052fc3f5
Now: fixed

`createAppServices` now passes the workspace to the World File service. Export awaits `flushAll()`, checks `hasUnsavedChanges()`, and takes the storage dump only if the documents saved. The document session's flush notices an edit even before Slate's deferred change notification. The new adapter-parameterized test edits a real workspace document while autosave is held, verifies the export contains the latest prose, then injects failed saves and verifies export returns `unsaved_documents` instead of a stale file. Those tests pass on both adapters, and Settings describes the failure in plain words.
