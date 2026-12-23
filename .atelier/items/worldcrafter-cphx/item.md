---
schema: atelier.item
schema_version: 3
id: worldcrafter-cphx
title: Undo any one change and keep everything written since
status: approved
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

### After round 2: the approval's condition

When a Redo, or an Undo after a Redo, could change nothing because everything had changed since, the line said so but hid the older text, Copy and Put back. It now shows them, for the change that was actually tried. Two tests in `app/run-change.app.test.tsx` cover both orders and fail on the round 2 code.

What stayed is now also described from the entries of the change being taken back, not always the agent run's. An undo can touch a record its run didn't, such as an annotation written since. That part has no test of its own.

As before, what a Redo or Undo that changed nothing left is kept only until the page reloads. The line then goes back to what the last stored undo left.

### Round 2: what the review found

All five fix-now findings were real. The code is in `a2250600`, and each has tests that fail on the round 1 code.

| Finding | Fix | Found by looking further |
|---|---|---|
| 1. Put back on a list dropped newer paragraphs | Only the items both orders share are moved; anything added since keeps its place | The same for paragraphs inside AI text, beats, branches, alternatives and scenes |
| 2. The caret landed before text typed during a hold | Waiting input now carries the caret on from where the write left it | Enter pressed during a hold, and a caret moved after the last key |
| 3. Put back on a paragraph from AI text did nothing and said it worked | It goes back into its AI text, or where that stood if it is gone. The line says "The older text is back." only when it is | A paragraph the change took out of AI text that is gone since wasn't listed at all |
| 4. A scene order that stayed wasn't listed | It is listed, with Put back | Orders held back because their writing is in Trash weren't listed either |
| 5. Undo deleted a count or time frame still in use | `references.ts` classifies every field that can hold an ID | `beforeSceneId`, a question's candidates and chosen answer, and documents or world entries named by follows, reveals and facts |

- **A new reference field can't be missed.** `RULES` in `undo/references.ts` is typed against the record types, so `tsc` fails when one gains an unclassified field that could hold an ID. I checked that by adding such a field for a moment.
- **Nothing that stays goes unlisted.** A generated test in `undo/plan.test.ts` checks this for documents.
- **Finding 6 is left as it is,** as the review recommended: undoing the deletion of an annotation after its document was deleted restores one with no document.

### The rule that nothing keeps a copy of a log entry

`architecture.md` gained this rule after round 1 was built. Three things broke it and are fixed:

- The stored undo report held the older texts. It now holds each part's name and the reason, and a test checks that.
- The app's memory of what stayed held them too.
- Put back wrote the text the page was showing. It now reads the log again.

`describe.ts` also ordered entries by `seq`, which means nothing across devices, and no longer does.

What was already right: an undo names its change by change ID, in its own ID and in `why.undoes`. The line stores nothing. It finds its run's change from the session and run number, so it survives a reload and a rewritten entry.

Two things for later items:

- `worldcrafter-m2op`: an open line shows what it last read. It reads again when it is mounted, when turns change and after each command, but not when sync rewrites an entry.
- `worldcrafter-tpzx`: two devices that undo the same change apart both write `undo/1/<change>`. That reads as one undo.

### Merged with `master` again, at `105eb683`

`master` had changed none of the files this item touches. I merged it because `bun run check` failed twice here on a test in `find-dialog.app.test.tsx` that starts a child process and passed 5 seconds on the busy machine. `worldcrafter-tvir` gives those tests 30 seconds.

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

- **The undo command** (`app/src/undo/`). `plan.ts` decides part by part, `undo.ts` checks the records against each other and writes one batch, and `describe.ts` puts the result into words. An undo has the ID `undo/<n>/<change>`, so the log itself says what is undone. Which parts stayed and why is stored with it, under `undo-reports/` in the agent records. The older texts are read from the log.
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

After the approval's condition was fixed and `master` was merged at `9d785ddd` (Settings over the page):

- `cd app && bun run check` passes: 4,835 tests.
- The app builds, and `check:undo` (320, 860 and 1,400 px) and `check:settings` pass in headless Chrome.
- **`check:story-trees` passes only when the machine is quiet enough.** Its one failure is a time limit: unfolding 300 pieces must take under 100 ms, and took up to 180 ms while other work ran. Run in turn under the same load, this branch failed 1 time in 4 and plain `master` 2 in 4, so the cause is not this item.
- `check:first-prose` passed in round 2 and was not run again.
- The browser trial doesn't cover the caret and Put back fixes. Those have unit and app tests.

### Responses

- 1-66wg.1: fixed in a2250600abdf5560ff31c28175e56bf14c878e21
- 1-66wg.2: fixed in a2250600abdf5560ff31c28175e56bf14c878e21
- 1-66wg.3: fixed in a2250600abdf5560ff31c28175e56bf14c878e21
- 1-66wg.4: fixed in a2250600abdf5560ff31c28175e56bf14c878e21
- 1-66wg.5: fixed in a2250600abdf5560ff31c28175e56bf14c878e21
- 2-gw41.6: fixed in ef05c3511b966150a1856f01e6600596b5dff27f
