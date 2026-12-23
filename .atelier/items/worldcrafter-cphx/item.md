---
schema: atelier.item
schema_version: 3
id: worldcrafter-cphx
title: Undo any one change and keep everything written since
status: changes_requested
mission: worldcrafter-cele
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8ce18856-69d6-4803-b5cd-cb01378b00ce%3Adelegate-task%3Ad841757b-ea27-4fec-b778-178f2d2fa95d
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:49.248Z
---

## Goal

When the agent changes something the writer doesn't like, one click takes it back, and everything written since stays. This is what lets the agent act without asking first.

## Done when

- [x] Any recorded change can be undone, following decision 4. Parts that changed since stay as they are, and the result lists each one with its older text.
- [x] Tests cover later edits to other paragraphs and to the same one, moved and deleted neighbours, blocks and records the change created or deleted, a created record that later work refers to, and passage alternatives added since.
- [x] Undo is one change of its own, written in one transaction across every document and record it touches. A failure part-way changes nothing, tested with three scenes of which two are open, plus story records. Undoing it brings the first change back. Undoing the same change twice does nothing the second time and says so.
- [x] The story is always one the app can read afterwards, checked by the same rules as any story edit.
- [x] Undo in an open scene or article goes through its live session: unsaved typing is saved first and kept, the cursor stays put where its text survives, no reload is needed, and Ctrl+Z afterwards doesn't bring back or garble undone text.
- [x] Each line of "Writing under an open editor" in the mission's `architecture.md` holds and has a test: the decision and the write are one step, nothing typed between the save and the patch is lost or quietly restores an undone part, a session that is still loading is covered, the next save records nothing, and beats, alternatives and provenance held in memory don't come back.
- [x] If a document it touches can't be saved or has text generating in it, Undo changes nothing and says what to do.
- [x] After an agent run that changed something, one quiet line in the conversation it came from says what changed, such as "Changed 4 articles and 2 scenes", with **Show** and **Undo**. It is still there after a reload. Show lists each part before and after.
- [x] When some of it couldn't be undone, the line says what stayed and why, and each older text can be copied or put back.
- [x] A read-only tab offers Show and not Undo.
- [x] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [x] `cd app && bun run check` passes.

## Scope

In: undoing one change, writing to an open document from outside its editor, and the line after an agent run. Out: browsing history, restoring a whole document or world, and agent edits to prose.

## Report

Any recorded change can now be taken back while everything written since stays, including in scenes that are open. Under each agent turn that changed something, one line says what, with Show and Undo.

### Merged with `master` at `3c653cbf`

- **`app/scripts/story-tree-trial.ts` conflicted.** `worldcrafter-75dy` rewrote the trial, and this branch had moved its input helpers to `scripts/chrome.ts`. It is 75dy's trial, using the shared helpers.
- **`app/src/app/anchored-talk.app.test.tsx` conflicted.** psh6 and 75dy had fixed the same viewport problem. It is `master`'s version.
- **psh6's `item.md` did not conflict,** but Git kept this branch's `status: open`. It is `master`'s file, `status: approved`.
- **No code under `app/src` changed for the merge except tests.** `scripts/chrome.ts` gained the Escape key and no longer exports three helpers nothing else uses.

### The story tree page's own Undo

It does not affect what an agent's line shows or takes back, since no agent tool writes story trees. A tree undo is an ordinary command in the log, a second `renameTree` for a rename, and `why.undoes` is not set. For `undoChange` this means:

- Undoing a rename the page already took back answers `nothing`, not `already`, and writes nothing.
- Undoing the page's undo brings the rename back. A test in `undo/undo.test.ts` covers both.
- The page's Undo passes the text it expects, so one that is out of date after `undoChange` should be refused rather than overwrite. I read that in the code and did not test it.

`worldcrafter-m1ro` will list these changes, so it should know two things. A tree undo will read as another rename unless the page's commands start naming what they undo. And `undoChange` refuses while a tree's text is being written, but not while a piece has an unsaved edit. Removing such a piece would leave the edit with nowhere to be saved.

### What was built

- **The undo command** (`app/src/undo/`). `plan.ts` decides part by part, `undo.ts` checks the records against each other and writes one batch, and `describe.ts` puts the result into words. An undo has the ID `undo/<n>/<change>`, so the log itself says what is undone. What stayed is stored with it, under `undo-reports/` in the agent records.
- **Writing under an open editor.** `Workspace.writeOutside` is general, for `worldcrafter-2zwj` and `worldcrafter-yx9v` to reuse. The steps are in `docs/rebuild/history.md`, "Writing under an open editor".
- **The line** (`app/src/app/run-change.tsx`, `app/src/app/undo.ts`). After an undo the button is Redo. What stayed is listed with its reason, Copy and Put back.
- **A browser trial**, `bun run check:undo`. It shares its input helpers with the story-tree trial, through `scripts/chrome.ts`.

### Where each rule is tested

| Rule | Test |
|---|---|
| Later edits, neighbours, created and deleted records, alternatives | `undo/undo.test.ts`, on both adapters, and generated cases in `undo/plan.test.ts` |
| Three scenes, two open, plus story records; a failure part-way | the last tests of `undo/workspace.test.ts` |
| Each line of "Writing under an open editor" | `undo/workspace.test.ts`, `editor/outside-write.test.ts`; provenance in `generate/generate.test.ts` |
| The line, reload, what stayed, refusals, read-only | `app/run-change.app.test.tsx` |
| Layout, touch, keyboard and a real caret | `scripts/undo-trial.ts` |

### Choices a reviewer may question

- **Ctrl+Z after an undo reaches only later typing.** The editor's undo stack is cleared, one of the two options `architecture.md` gives. Typing from before the undo can no longer be undone with Ctrl+Z.
- **Undo is refused, not queued,** while text generates in a document it touches or an unsaved summary or title belongs to a record it would remove.
- **Talk records, requests and agent sessions are never undone.** A turn stays in the conversation after its changes are taken back.
- **There is no confirmation,** because Redo brings the change back.

### Limits

- No agent tool writes prose yet (`worldcrafter-yx9v`). The browser trial writes the agent's prose through the app's own storage code, under the run's change ID.
- In a single pane, changing tabs drops the caret whether or not anything was undone; I checked this without an undo. The trial therefore checks that the caret stays put only at 1,400 px, where the scene and topic are side by side. At 320 and 860 px it places the caret again.
- The read-only tab is covered by an app test, not by the browser trial.
- Not tried with a real model or on a real world of Sumeet's.

### Validation

- `cd app && bun run check` passes after the merge: 4,796 tests.
- The app builds, and `check:undo` (320, 860 and 1,400 px) and `check:story-trees` pass in headless Chrome after the merge. `check:first-prose` passed before it and was not run again.
