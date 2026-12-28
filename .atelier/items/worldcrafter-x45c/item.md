---
schema: atelier.item
schema_version: 3
id: worldcrafter-x45c
title: Make Ctrl+Z take back the last beat change, and fix what a first-time writer tripped on in the beat editor
status: building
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

- [ ] The trial's two sequences are tests that fail on `56d5f36a` and pass now: typing under one beat, removing another, Ctrl+Z brings the removed beat back and keeps the typing; and adding a link then Ctrl+Z removes that link. The same holds for adding a beat, rewording one and removing a link, with Redo, in an open editor, with the stored story and the page agreeing after a reload.
- [ ] No typed text can be undone by a Ctrl+Z pressed after a later beat change, and History shows the text of a typing session that was undone and redone.
- [ ] The picker shows facts, and every other kind a beat can link to, without a search.
- [ ] Only one beat looks active; the word count lines up in Beats view on 4K; "Draft N unwritten beats" no longer reads as a beat.
- [ ] `bun run build`, then `check:beats`, `check:undo` and `check:arrows` pass, `check:beats` covers the two Ctrl+Z sequences at both sizes, and `bun run shots <dir>` passes with the scene and beat pictures looked at on both screens.
- [ ] `cd app && bun run check` passes.

## Scope

In: the beat editor's undo stack for beat changes, the link picker's first list, and the three small faults above, with their tests and pictures.
Out: how beats and prose are kept matching, Text view's contents, Undo on touch (`worldcrafter-wh8d`), the co-author's Undo (`worldcrafter-m5ns`), and any other page.
