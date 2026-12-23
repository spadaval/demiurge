---
schema: atelier.item
schema_version: 3
id: worldcrafter-m1ro
title: See how a scene, an article or a paragraph got here, and take any of it back
status: approved
mission: worldcrafter-cele
labels: []
priority: high
blocked_by:
- worldcrafter-cphx
implementers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3A724b3b7f-b307-49f1-9541-594d05b0f1c2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:49.809Z
---

## Goal

A writer can answer "what did this say before, and where did it come from?" for a scene, an article or one paragraph, and take back any earlier wording. Today Demiurge saves copies of every document and gives no way to open them.

## Done when

- [x] Every scene, article and Scratchpad document has a **History** that lists its changes, newest first, with who made each and when. Typing appears as sessions of work, not one line per save.
- [x] Choosing a change shows the document as it was then, with what changed marked. Nothing is altered by looking.
- [x] The writer can restore the whole document to that moment or put back one paragraph. Both are ordinary changes that can be undone, and both work with the document open.
- [x] From a paragraph, the writer can see its earlier wordings, including ones from before it was split, joined, moved or accepted from an AI segment where its ID survived, and the request behind any wording a model wrote.
- [x] A document that has been deleted or put in Trash still shows its history from Trash.
- [x] A document with 5,000 changes opens its history in under a second on this machine, measured in the Chromium trial.
- [x] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [x] `cd app && bun run check` passes.

## Scope

In: the history of one document or paragraph. Out: the history of the whole world, which is worldcrafter-0e3x. History here reaches back to when recording began. Nothing older is kept (decision 7).

## Report

A scene, an article, a loose draft and the World Scratchpad now have a History that answers what a text said before and who changed it, and any of it can be put back. A paragraph has its own, with the request behind what a model wrote. The storage files were not edited. `document-session.ts` was, after approval and in one place, described next.

### After round 1

- **Regenerated text could be recorded as the writer's typing. This is new code no reviewer has seen, in the save path** (`c004cfff`, `app/src/workspace/document-session.ts` lines 386 to 391, 409, 490 and 492). A save with several steps checks the newest text once, before it writes. A generation that ended during that save added its text to a step already settled, so the text was left out and saved later as "Typing". It showed when Regenerate followed typing that wasn't saved yet and the reply was very quick. The text itself was never lost. History can't correct it, because only the log says who wrote what. Such text now gets a step of its own. The bug was on `master` before this item.
- **1-4969.1 (the condition)** holds, and went further than the text's heading and the row's detail. The leftover title also named the whole History page of a scene in Trash, a deleted scene's prose in Trash's "Deleted writing", and scenes in Undo's messages. A document a scene or an article has now goes by that record's name in all of them (`fcd2362d`).
- **A regeneration and a version switch, checked against worldcrafter-2zwj.** Both read sensibly in a document's and a paragraph's history, after three changes. A regeneration was listed as "Wrote text" and is now "Regenerated AI text". A version switched to after it was accepted opened the request of the regeneration made from it, and now opens its own. Restoring a text from before the first regeneration left the versions pointing at text no longer on the page, and now moves them back.

### After the second look at `fcd2362d`

- **Restoring could leave a passage pointing at text that isn't there.** True, and in two more cases than the one reported: when the version the passage began with was discarded since, and when the moment itself had that state. Now a passage with no version in the restored text is closed (`app/src/undo/passages.ts`). It has nothing to choose for, and a switch would refuse anyway. Undoing the restore brings it back exactly, and so does restoring a later moment that had it.
- **Going forward also brings back a passage the writer closed on purpose.** The log can't tell the two apart, and losing versions is worse than having to close them again.
- **Undo of a plain change could do the same.** It happened in 55 places over 60 random histories. Undo now keeps a paragraph the writer has made versions of since, reported as "something written since uses it", and takes the rest back. It doesn't put back a passage whose text is gone, and neither does "Put back". This changes `planUndo` and `undoChange`, which worldcrafter-cphx built, so it deserves a reviewer's look.
- **Left as they were:** a passage whose paragraph the writer had deleted before the undone change, since undo puts back what was there; and "Put back" of one paragraph, which takes nothing out.
- **An older alternative of a few words inside a paragraph** is kept while its paragraph is there, but isn't pointed at another version. Switching it can then refuse, with a message.

### What was built

- **Restoring** (`app/src/undo/undo.ts`, `restoreMoment`). It uses the write path worldcrafter-cphx built: `putBack` and `restoreMoment` now share one function, `rewrite`, and both reach open editors through `Workspace.writeOutside`. There is no second path.
- **Reading** (`app/src/app/document-history.ts`). Rows, the text at a moment, a paragraph's wordings, requests and deleted documents, all read from the log when shown. Nothing copies what an entry says.
- **The page** (`document-history-page.tsx`), a tab at `/history/<id>`, with `?block=` for a paragraph. It opens from the document toolbar, the Scratchpad's head and Trash.
- **A browser trial**, `bun run check:history`. It shares its seeding with the undo trial through `scripts/trial-world.ts`.

The design is in `DESIGN.md` ("History") and `docs/rebuild/history.md` ("A document's history").

### Where each line is tested

| Line | Test |
|---|---|
| List, typing as sessions, names | `document-history.test.ts`, "the list of changes" |
| The text then, marks, looking writes nothing | same file, "the text at a moment", and the trial, which compares the log's length |
| Restore and put back, open and closed, undone and redone | `undo/restore.test.ts` on both adapters, `document-history.app.test.tsx`, the trial |
| Wordings through a split, join, move and acceptance | `document-history.test.ts`, "a paragraph's wordings" |
| The request: prose, a switched version, an agent's turn | the trial, `document-history.test.ts`, `run-change.app.test.tsx` |
| Trash and deleted documents | `document-history.app.test.tsx`, the trial |

### Measured

A scene of 200 paragraphs with 5,000 changes, in headless Chrome on this machine over four runs of the trial: the list opened in 72 to 90 ms and the newest text in 281 to 399 ms. The trial fails if either takes a second.

### Choices a reviewer may question

- **The document toolbar has six tools instead of four.** Tests in `scene-check.app.test.tsx` and `writing-count.app.test.tsx` counted four, or none in a read-only tab. I changed the numbers to six and two. What those tests guard, that the scene check adds no tool of its own, still holds. `DESIGN.md` no longer calls the toolbar unchanged.
- **A command without wording is only "Edited".** `COMMANDS` words the ones that can touch a document. So nothing is presented as something it isn't, including a story tree's own undo, but a new command reads "Edited" until someone words it.
- **Restoring keeps the alternatives and beats made since,** because they are choices the writer still has. Each passage points at the version that is in the text again, or is closed when that text has none.
- **A scene's or article's title doesn't go back with its text.** The name belongs to the story record. A loose draft's title does go back.
- **Edited sentences are marked by word, rewritten ones whole.** Below 30% shared words, word marks were unreadable in the first screenshots.
- **Nothing asks first,** because Undo is beside each restore.

### Limits

- **Deleted documents are found by reading every change that isn't typing,** each time Trash opens or the document list changes. It runs after the rows show. I did not measure it in a large world. An index in storage would fix it if it is slow.
- **Nothing in the app deletes a document for good today** except undoing its creation and restoring a version. The tests and the trial delete one through storage.
- **Moving a paragraph isn't in its wordings,** since its words didn't change. The document's History shows the move.
- **Another device's changes aren't listed.** `storage.history` lists only what this device wrote, and worldcrafter-m2op covers the rest.
- **A page boundary can split one stretch of typing** into two rows, when text was generated during it.
- The read-only tab is covered by an app test, not by the trial. Nothing was tried on a real world of Sumeet's or with a real model.

### Validation

With `master` merged at `7508a922`, after all the fixes above:

- `cd app && bun run check` passes as one command: 5,072 tests.
- `bun run build`, `check:history`, `check:undo` and `check:regenerate` pass. History opened in 78 ms and the newest text in 282 ms.
- Two property tests in `regenerate.test.ts` play 25 random histories of regenerating, switching, discarding, accepting and deleting on each storage. One restores every moment, checks every passage, opens the document, and undoes the restore to exactly what was there. The other undoes and redoes every change. I also ran 1,000 histories once, with no failure.
- The new tests were run on the code before each fix and failed, except two that guard what already worked: a draft's own title, and a record of passages the app can't read.

Before review, with `master` merged at `bdbd8b38`:

- `cd app && bun run check` passes: 4,894 tests.
- `bun run check:history` passes at 320, 860 and 1,400 px with touch, mouse and keyboard. I read the screenshots at each width. The first run passed a page whose text column was one letter wide at 1,400 px, so the trial now also checks width and overlap.
- `bun run check:undo` passes after its seeding moved to a shared file. `check:first-prose` passed before the last merge of `master`, which only brought story tree work; the article page has the new tools. `check:story-trees` and `check:settings` were not run, since their pages didn't change.

### Responses

- 1-4969.1: fixed in fcd2362d0c94caf4d19b1b9f8d70713e82af056f
