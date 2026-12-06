---
schema: atelier.review
schema_version: 3
round: 4
commit: bd09265c060979ffe5d60756fe8c4439d114256f
reviewers:
- thread:delegated-task:command%3Amcp%3A71e15948-3edb-4ab6-8ae8-603eacef4a69%3Adelegate-task%3A157825ce-c398-4c95-b3d3-d4b87cb7a50d
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T17:52:54.214553973Z
---

## Summary

Reviewed the carried finding and the changes since `dba128282e19949dc91f418c2dc5dbd4c33ebe94`, concentrating on commit `6b609407978e1f1b64f39ed8f15ed812fd3349ce`: the single scene-name owner, title field, name consumers, released-document writes, and their bible, story and document-session queues. Earlier rounds' size assessment and untouched requirements stand.

TypeScript passes. `cd app && bun run check` fails at Biome's import-order errors in `gloss.tsx`, `rail.tsx` and `shell.tsx`; it also reports three unused-variable warnings. Running `cd app && bun test` separately passes all 1,811 tests. The ten manuscript app tests also pass independently, including the carried race's regression and the failed-rename recovery test.

Exercised three additional cases against the actual app services and rendered title field in happy-dom, over memory storage with the next story-record batch held behind a promise. Each fails independently: releasing a document replaces concurrently saved prose; an earlier rename's completion replaces a newer draft in the focused title field; and renaming back to the current persisted title is acknowledged without being queued. The reproductions and results are described below. No storage operation failed. I did not drive a browser or rerun the layer measurement, whose implementation did not change in this round.

## Finding 1: Important: An older scene-name write silently replaces a newer saved title
Recommendation: fix now
Was: 3-atqa.2
Response: fixed in 6b609407978e1f1b64f39ed8f15ed812fd3349ce
Now: fixed

The synchronizer has been removed. Both distinct rename commands now enter the story queue, and the passing held-batch regression ends with `Second title` in the scene and every displayed name. A linked document's stored title is intentionally no longer authoritative, in accordance with the mission lead's single-name contract. Findings 3 and 4 cover separate pending-edit failures in the replacement path.

## Finding 2: Important: Unlinking a scene can overwrite prose that has already saved

Recommendation: fix now

`app/src/story/store.ts:528-536` loads the entire document, then includes that old content in the later story batch just to change its title. The story command queue does not serialize document-session saves. A save between the load and the batch is therefore silently overwritten by `record: { ...document, title: scene.title, updatedAt: now }`. The manuscript subscription's later `setTitle` cannot recover the content when the session has closed.

Reproduced through `createAppServices` in a fresh real world:

1. Create a scene, open its prose, and rename the scene to `The storm`, so its stored document title differs from its scene title.
2. Start `bible.execute({ type: "removeScene", id })` and hold its next storage batch after the batch has been constructed.
3. Insert `New prose saved while unlinking` into the open editor and flush the session. Confirm the stored document contains that text and the session reports `saved`.
4. Close that document's tab successfully, then release the removal batch and refresh the bible.

The loose document keeps the title `The storm` but its stored prose is empty again. There is no open session and `workspace.hasUnsavedChanges()` is false. The same stale full-record write is used for unlinking and relinking. Preserve the title transfer without writing an earlier copy of the prose over a concurrent save, by coordinating with the document writer or applying a title-only update to the current document within the storage transaction. Add a held-batch regression that saves and closes the prose before release and verifies that the saved text survives.

## Finding 3: Important: Completing a pending rename erases newer typing in the title field

Recommendation: fix now

`app/src/app/pages.tsx:119-122` unconditionally replaces `draft` whenever the persisted scene title changes. Scene renames now complete asynchronously, so the writer can already be editing a newer title when an earlier rename reaches `bible.state`. That completion discards the new typing, even while the field retains focus.

Reproduced in the rendered title field: type `First title` and blur with its story batch held; focus the field again and type `Second title in progress` without blurring; then release the first batch. The focused input changes from `Second title in progress` to `First title`. The newer text is gone before it can be committed. The existing overlapping-renames test calls the service directly, so it does not exercise this draft loss.

Track whether the draft has changed since the submitted rename, and preserve newer input when an older command completes. Keep adopting external scene-name changes when there is no newer local edit. Add a regression through the title field that holds the first write, types the newer draft, releases the write, then commits and reloads the newer title.

## Finding 4: Important: Renaming back to the current title is dropped while a rename is pending

Recommendation: fix now

`app/src/app/manuscript.ts:184-194` compares the requested name to the current bible snapshot before entering the command queue. While an earlier rename is pending, that snapshot still holds the old name. A later request to return to that name exits with `Ok` and never reaches storage. `TitleField.commit` has the same premature equality return at `app/src/app/pages.tsx:124`.

Reproduced with a new `Untitled` scene: hold the story batch for `manuscript.rename(documentId, "First title")`; call `manuscript.rename(documentId, "Untitled")`, which immediately returns `Ok`; then release the first batch and refresh. The final saved title is `First title`, although the last requested title was `Untitled`. Through the field, typing the original title and blurring while the first request is pending is also discarded by its equality check.

Judge whether a rename is a no-op against the queued state or the latest pending intent, rather than only the currently displayed persisted title. Cover the original-name reversal through both the service and the title field with the first story write held, and verify that the last requested name persists after release and reload.
