---
schema: atelier.item
schema_version: 3
id: worldcrafter-x45c
title: Make Ctrl+Z take back the last beat change, and fix what a first-time writer tripped on in the beat editor
status: changes_requested
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Ac9efb7f3-dd61-4006-8736-971c80c1bd63%3Adelegate-task%3A26ce748d-f182-43ed-bd16-985cbcdaa458
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T14:26:59.670Z
---

## Goal

A fresh agent tried the merged beat editor (`worldcrafter-vrfy`) as a first-time writer on both target screens, with only a goal and without the brief, the docs or the source. Its screenshots are in `/home/supadava/beat-trial-2026-12-28/` (`desktop/` and `fold/`, numbered in order). One thing it found loses writing, and four are faults in what `worldcrafter-vrfy` added. This item fixes those five. It owes mission criterion 5.

1. **Ctrl+Z after a beat change undoes something else.** The trial wrote a sentence under the beat "She lies to him…", removed the beat "From inside, something knocks", and pressed Ctrl+Z. The sentence vanished and the beat stayed removed (`desktop/050`, `051`). Redo did nothing until the caret was back in the prose (`052`, `053`), and in the first session the sentence was gone for good: History showed only "Empty paragraph" (`desktop/045` to `049`). It also saw Ctrl+Z pass over a link it had just added and undo an earlier reorder instead (`desktop/033`). The cause to fix: a beat change made in the editor that moves no paragraph (removing or adding an unwritten beat, rewording one, adding or removing a link, folding is not one) is not a step on the editor's undo stack, so Ctrl+Z takes back the last step that is, usually typing. `worldcrafter-vrfy` already put order-only moves on that stack (`pushUndoStep`). Every beat change the writer makes in the editor gets the same treatment, so that Ctrl+Z always takes back the last thing they did and Redo puts it back, wherever the focus is.
2. **The link picker hides facts.** The `+` on a beat opens "Link a record" with eight people, places, objects and events and no facts, and nothing shows there are more; the trial found a fact only by typing a word it happened to know (`desktop/029`, `fold/034`). The list a writer first sees must let them reach every kind that can be linked without knowing its name.
3. **Two beats look active at once** (`fold/013`).
4. **In Beats view on 4K, the word count is out of line** on a beat with two drafts (`desktop/019`).
5. **"Draft 2 unwritten beats" reads as the first beat of the plan**: the same grey text directly above the first header (`desktop/008`). Make it look like the action it is.

Not for this item, because they are older than this mission or are how the app is meant to work: writing prose under a beat updates the beat's sentence, and rewording a beat changes its prose, each with "Put it back" and "Keep"; "Keep hidden" under an active beat; speaker names and AI text showing in Text view; no way into the demo world from the app; and no Undo for typing on the Fold, which is `worldcrafter-wh8d`. The trial also noted that the page shifts when a beat's header opens and closes, and that one of its clicks missed because of it. That is the cost of headers in the text's flow, which Sumeet will judge on his screens; don't redesign it here, but if a header opening can be made to move the line under the pointer less at no cost, say so in the Report.

## Ready for review

- [x] The trial's two sequences are tests that fail on `56d5f36a` and pass now: typing under one beat, removing another, Ctrl+Z brings the removed beat back and keeps the typing; and adding a link then Ctrl+Z removes that link. The same holds for adding a beat, rewording one and removing a link, with Redo, in an open editor, with the stored story and the page agreeing after a reload.
- [x] No typed text can be undone by a Ctrl+Z pressed after a later beat change, and History shows the text of a typing session that was undone and redone.
- [x] The picker shows facts, and every other kind a beat can link to, without a search.
- [x] Only one beat looks active; the word count lines up in Beats view on 4K; "Draft N unwritten beats" no longer reads as a beat.
- [x] `bun run build`, then `check:beats`, `check:undo` and `check:arrows` pass, `check:beats` covers the two Ctrl+Z sequences at both sizes, and `bun run shots <dir>` passes with the scene and beat pictures looked at on both screens.
- [x] `cd app && bun run check` passes.

## Scope

In: the beat editor's undo stack for beat changes, the link picker's first list, and the three small faults above, with their tests and pictures.
Out: how beats and prose are kept matching, Text view's contents, Undo on touch (`worldcrafter-wh8d`), the co-author's Undo (`worldcrafter-m5ns`), and any other page.

## Report

Ctrl+Z after a beat change now takes back that change and leaves the sentence typed before it alone. Redo makes the change again.

### Still open

- **`check:arrows` failed once in 14 runs.** The review ran it 10 more times without a failure, and nothing in this item runs on the Scratchpad page where it failed. It is an older timing race between `arrow-caret.ts` and `InputSelectionPlugin`.
- **Text typed and undone within a minute still doesn't show in History.** That is how History has always worked: typing in one open document is one row until a pause of a minute, and the row shows what changed from its start to its end (`docs/rebuild/history.md`, "A change"). The saves in between are in the log, but no page shows them. Text undone within 0.6 seconds of typing, before any save, isn't logged at all. I left this as it is. A sentence that is undone and redone does show, and a test covers it.
- **Ctrl+Z after removing a beat doesn't bring back other records' references to it**, such as a fact that is about the beat. Knowledge of the beat is deleted with it and stays deleted. History's Undo brings both back. Only the co-author and the story CLI can make such references.
- If a beat's sentence is changed and Draft is then pressed on another beat, the first beat may say "The text may not match this now" instead of being matched by itself.

### The cause

The item's reading holds: only a move put a step on the undo stack. There was a second cause. After a beat was removed or added, the focus was on nothing, so no one handled Ctrl+Z or Redo. That is why Redo "did nothing until the caret was back in the prose". The page now handles both keys then.

Before: the 11 tests in the `CHANGES` table, run on the old code, gave 10 failures and 1 pass.

| Beat change | Ctrl+Z before | Now |
| --- | --- | --- |
| Remove, without text | The beat stayed removed | Taken back |
| Remove, keep its text | The beat stayed removed | Taken back, with its paragraphs |
| Add | The beat stayed | Taken back, also from the empty line that Enter opens next |
| Reword | The new wording stayed | Taken back. If the text was changed to match, the first Ctrl+Z takes that and the second the wording |
| Keep hidden (Detail, Purpose and Reader learns save the same way) | Stayed | Taken back |
| Add a link of any kind (Shows and Tests included) | Took the typing before it | Taken back |
| Remove a link | Took the typing before it | Taken back |
| Mark or unmark a flashback | Took the typing before it | Taken back |
| Move, without text | Taken back | Taken back |
| Move, with text | Order taken back, but "The text may not match this now" stayed | Both taken back |
| "It's fine" | Stayed | Taken back |
| "Put it back" on a beat that followed its text | No step of its own (from the code) | A step like any other, without a test of its own |
| Keep suggested beats | No step (from the code) | One step for all of them |
| Folding, and marks the app sets itself | Not a step | Not a step |

A step holds only what it changed (`beat-steps.ts`), so a link the co-author made meanwhile stays when the writer's is taken back.

### The other four

- **Picker:** it lists every record, facts first, with a button for each kind the world has. The list scrolls, and its last row is cut to show that.
- **One active beat:** a beat whose text has the caret is no longer amber while another beat's header is in use.
- **Word counts** are one column, also beside a beat with two drafts. A new shot, `beats-two-drafts`, fails if they aren't.
- **"Draft N unwritten beats"** is now bold amber at the right, above each beat's own Draft.

### Added: a press on a beat is no longer lost

With one beat's header open, a press on "Type here" under another did nothing. The header closed as the mouse went down, the page moved, and the click ended on something else. This is probably the trial's missed click. Headers now open and close after the press ends, and the page scrolls so that what was pressed stays under the pointer, as already happened for presses in the prose. Near the top or foot of a page it can't scroll enough, so there the page still shifts.

### Checks

- `bun run check`: 6962 pass, 1 skip, 0 fail, after merging `origin/master` (no conflicts).
- `check:beats` and `check:undo`: PASS. `check:arrows`: 13 of 14 runs PASS, as above.
- On the old build, `check:beats` fails both Ctrl+Z sequences at 3840 and 875. For the removal I had to take the focus off the open header first, because of the lost press.
- `bun run shots`: 497 pictures, no failure. I looked at the scene and beat pictures on both screens, in `/home/supadava/beat-x45c/shots`. The steps of `check:beats` are in `/home/supadava/beat-x45c/trial`.

### Round 2

Pressing `⋯` on one beat while another beat's header was open closed the menu at once, or left it 66px below its button. Both are fixed, and so are the two other faults of the same mechanism.

- **The cause (`1-tqva.1`):** the header closed just after the click, so the page scrolled under a menu that had already opened. `after-press.ts` now closes the header first, scrolls the page to keep what was pressed in place, waits two frames for the browser to report the scroll, and only then passes the click on. `menu.tsx` is unchanged.
- **It covers everything on the page that can be pressed**, except the grip, which keeps the focus where it was.
- **A menu also waits for the open header's sentence to be saved**, because the save adds a line above it. Draft still goes before that save, so a beat whose sentence was just changed may say "The text may not match this now" instead of being matched by itself.
- **The fold arrow (`1-tqva.2`)** of another beat now works.
- **A cancelled press (`1-tqva.3`)** now closes and saves the header it left. A test covers it.
- **A later change from outside (`1-tqva.5`)** to a beat's sentence or another plain field now stays when the writer's own change is undone. That Ctrl+Z then does nothing visible. The "text may not match" mark is the exception, because the app keeps it in step by itself.
- **`1-tqva.4`** stays deferred, as above.

`check:beats` now presses these with another header open, at 3840 and 875, at the top and scrolled: the menu, the menu after an unsaved sentence, the fold arrow, a draft's arrow, another beat's sentence, the prose, "Type here", Draft, "+ Add a beat", the notice's Undo and a link's record. It also drags the grip. A link's remove button and `+` exist only on the beat in use, so they can't be pressed this way, and the check makes sure of that. Round 1's build fails on the menu and the fold arrow.

### Responses

- 1-tqva.1: fixed in ab02109bc5e03f8987a16d763743a49c4cc3f228
