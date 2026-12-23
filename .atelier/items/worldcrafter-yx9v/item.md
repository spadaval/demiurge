---
schema: atelier.item
schema_version: 3
id: worldcrafter-yx9v
title: The agent edits prose directly, and one Undo takes it back
status: approved
mission: worldcrafter-cele
labels:
- ai
- editor
- feature
priority: high
blocked_by:
- worldcrafter-2zwj
implementers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3Afaa95675-b492-476c-815d-bdbdebf88bf2
ready: null
trivial: null
caused_by: null
created_at: 2026-10-17T07:07:33.752010096Z
---

## Goal

The writer says "make Mara colder through chapter 3" and the agent changes the prose. Today it can only talk about it: it can read scenes, but has no way to edit one.

This was first planned as suggestions to accept or reject. Sumeet settled on 2026-12-22 that easy undo beats an approval step, so edits apply at once.

## Done when

- [x] The agent can read a scene, or an article that has prose, as blocks with IDs, including typing not saved yet in an open editor. Today it gets prose without IDs and only for what it was first sent.
- [x] The agent can replace, insert and delete blocks in scenes and in articles that have prose, naming blocks by ID. Unchanged text inside a replaced block keeps its marks and links.
- [x] Edits apply without an accept step. One request is one change, and one Undo reverses it across every document it touched (worldcrafter-cphx).
- [x] Edited paragraphs carry the mark in decision 11, which leads to the request and can be dismissed. They are not wrapped in an AI segment.
- [x] If the text changed since the agent read it, including unsaved typing in an open editor, that edit isn't applied. The agent is told, and can read again and retry.
- [x] An open document updates in place without losing typing, the cursor or a running generation.
- [x] Block IDs stay unique and passage alternatives, beats, citations and Talk passages on untouched text stay attached. Writer notes (`[[ ]]`) are never sent, and an edit doesn't lose them.
- [x] The Scratchpad, anything in Trash and inactive alternatives can't be read or edited this way.
- [x] The agent edits prose only when the writer asked for a change to the text. A scripted test shows that questions and planning requests leave prose alone.
- [x] A test asks for a change across three scenes with a simulated model, then undoes it after the writer has edited one of them.
- [x] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md, DESIGN.md and `docs/rebuild/story-agent.md` describe it.
- [x] `cd app && bun run check` passes.

## Scope

In: edits to prose that exists. Out: drafting a whole scene from its plan, and creating an article's document or tracing mentions through article prose, which are worldcrafter-h0zg. The quality of a model's edits is for Sumeet to judge.

`docs/rebuild/data-model-boundaries.md` (Boundary 3, entry point 2) describes naming blocks by ID.

## Notes

- 2026-10-17 [note] From the wtj4 block-ID review (2026-10-17): (R3) set_node is not guarded, so setNodes({id}) can duplicate an ID and unsetNodes('id') can remove one. AI edit operations must edit blocks in place without touching id, or BlockIdPlugin must dedupe/refill on set_node; decide when building edit proposals.
- 2026-10-17 [note] From the efkh generate review (2026-10-17): (R5) undoing an accept brings the segment back as ready while its provenance stays archived as accepted (re-accepting writes no record; regenerating doesn't mark it replaced), and undoing a saved generation leaves an active record for a segment that no longer exists. Text is never lost, but 'archived' can't be trusted; reconcile provenance with the document on undo/redo (or on save) when building edit proposals, which add the same problem. (R8) commands that change node properties (setNodes/toggleBlock from a future toolbar) bypass the generating-segment guard.
- 2026-10-17 [note] From the efkh re-review (2026-10-17): if a regeneration's new segment is deleted mid-stream and reading the old provenance record fails with a storage error, the replaced blocks are written to no record (they survive only in undo history and the open-time snapshot). A blind archive would overwrite the existing record, so don't; instead request a snapshot when that read fails. Also: undoing a generation mid-stream then redoing brings back an empty ready segment with no provenance (harmless; writer can delete it).
- 2026-10-17 [note] From the efkh third review (2026-10-17): (R2) undoing a cross-boundary delete after a generation finished can leave a duplicated paragraph in the segment; a delete starting before a segment merges segment text into the writer's paragraph without marking it as AI (the same happens with ready segments by design). (R5) if a generating segment is deleted and the delete is undone before the stream ends, the segment returns as ready AI text with no provenance. Visible and editable, but provenance tracking of AI text across merges needs a rule when edit proposals land.
- 2026-10-18 [note] From the efkh fifth review (2026-10-18): undoing a generation mid-stream records it as cancelled with no provenance, but redo brings the segment back with the text it showed, so AI text sits in the document with no record (regenerate fails with no_provenance); with replace placement the redo also removes the old segment again without archiving it. No content is lost, only metadata; reconcile provenance on redo with the other undo/provenance work.
- 2026-10-29 [note] Moved out of the rebuild mission (worldcrafter-3otd) on 2026-10-29: it was planned for a manuscript-first app. Re-plan it under the story model (decision worldcrafter-ok5a, docs/rebuild/story-model.md) before scheduling it.
- 2026-11-05 [note] 2026-11-05: correction to the 2026-10-29 note: decision worldcrafter-03rp ended the typed story model (decision worldcrafter-ok5a is superseded) and the Structure first mission (worldcrafter-z9qs). Don't re-plan this under docs/rebuild/story-model.md. It stays in the loose backlog, unlinked from that mission, and is re-planned only if the notes-first mission (worldcrafter-p3k7) shows the product needs an app.
- 2026-12-22 [note] Rewritten around direct edits and undo in mission worldcrafter-cele. The review notes above still describe real traps; worldcrafter-2zwj owns the ones about regenerating and lost requests.

## Report

The writer can now ask on a Talk page for a change to the text, and the agent makes it: it reads scenes and articles as blocks with IDs, and replaces, inserts and deletes them. Edits apply at once. The Undo that already stands under the agent's turn takes all of them back, in every document.

### Choices to judge

- **"Only when asked" is partly a check and partly the prompt.** `editProse` must quote the words of the writer's latest message that ask for the change, and a quote that isn't there is refused. Code can't judge what the words mean, so a model that quotes a question as if it were a request gets through. The scripted tests show the refusals. They can't show how a real model behaves.
- **A note outlives its paragraph.** Deleting a block that holds `[[ a note ]]` leaves a block with only the note, since the agent never saw it.
- **An edit to an Original that has alternatives** starts a new version of the passage, as typing there does. The Original stays as it was.
- **The mark** is a thin grey rule beside the paragraph. Below 960px there is no margin to press, so the words "Agent's edit" stand by it. It isn't vermilion, because DESIGN.md keeps that for AI segments.
- **Ctrl+Z doesn't undo the agent's edit.** Writing under an open editor clears that editor's own undo steps (worldcrafter-cphx). The line under the turn is the way back.

### Where a dismissed mark is stored

The mark itself is stored nowhere: `app/src/undo/agent-marks.ts` compares each paragraph with what the log says agents' runs left there. A dismissal is an agent record under `agent-marks/<document>/`. It names the document, the block and the change ID, and holds no text, entry ID or `seq`. So it still fits when an entry is rewritten or comes from another device. If the entry is rewritten so that the block's "after" differs from the page, the mark goes too, dismissed or not.

### The traps in the notes

- **The duplicated paragraph at an AI segment's edge can't come from these edits.** They build the new content from the old and never run an editor delete. `block-edits.test.ts` covers a delete across the edge. The writer's own delete there is unchanged.
- **Block IDs.** An edit never writes to an existing block's `id`. New IDs come from the session, the call and the document, and are checked against the page and every stored alternative.

### Worth a reviewer's look

- `app/src/agent/prose-tools.ts`: what is refused, and the one batch that saves the document, its beats and alternatives, the session and its step.
- `editBranches` in `app/src/app/passages-model.ts`: how alternatives follow an edit. Some helpers moved there from `passages-controller.ts` unchanged.
- `loadStoryInQueue` in `app/src/story/store.ts` is new, because `loadStory` inside the story queue waits for itself.
- `projectAddressable` now cuts writer notes. Nothing in the product used it before.

Edits go through `Workspace.writeOutside`. `document-session.ts`, the storage files and `DB_VERSION` are not touched. worldcrafter-m1ro changes `app/src/app/undo.ts`, `DESIGN.md`, `PRODUCT.md`, `AGENTS.md` and `history.md` too, so expect small conflicts there.

### How it was checked

- `agent/prose-tools.test.ts` runs a scripted model over memory and IndexedDB storage. It covers the three-scene change undone after the writer edited one, stale and unsaved text, a running generation, Trash and the Scratchpad, questions and plans, a lost save, replay, and beats, alternatives, citations and passages.
- `app/run-change.app.test.tsx` covers the marks in the app: shown, opened, dismissed, after a reload and in a read-only tab.
- `check:undo` now has the stub model edit prose with the real tools, instead of faking the write. At 320, 860 and 1,400px, with touch at the first two and the keyboard at all three, it types in the scene, asks, and checks that the typing stays and that the marks cover nothing, open, dismiss and lead to the request. It found two faults, now fixed: the label crowded a heading or the tools above it, and opening the request replaced the scene. I also looked at the screenshots, AI segments included.
- `check:regenerate` and `check:first-prose` still pass.
- With `master` at `7508a922` merged in, `bun run check` passes as one command (4,942 pass, 0 fail).

### Not checked

- **A speaker's cue beside a mark.** The label makes room for a cue below 960px, but only the demo world has cues, so I haven't seen the two together.
- **Real models.** No provider was called.

### After round 1

Both deferred findings are fixed on this branch, at the lead's request, after merging `master` at `56d32263` (worldcrafter-m1ro).

- **1-clwt.1.** An edit that deletes all the text of a passage now closes the passage, as m1ro's restore does. Refusing would have blocked plain requests such as "cut these two paragraphs". The agent is told the passage had other versions, and Undo brings it back exactly. `passagesLost` in `app/src/undo/passages.ts` decides, on the same `missingBlocks` that undo uses. Replacing never loses a block ID. Inserting where the passage stood, in the same edit that deletes it, keeps it open on the new text.
- **A passage that had already lost its text** before the edit, as when the writer deleted it, is left alone. Undo treats it the same way. Closing it would throw away the writer's versions over an unrelated edit.
- **1-clwt.2.** A new paragraph takes the beat of the one the edit puts it after. Before, it took the beat of whatever stood above it afterwards, which was wrong when that paragraph was deleted in the same edit, and at the start of a document. AI text carries its beat on the segment, not on the paragraphs inside, and they take it on Accept. So a paragraph inside a segment needs none, and one after a segment takes the segment's.
- **With m1ro's undo,** the three-scene test passes unchanged. A new test has the writer make versions of a replaced and of an inserted paragraph, then undoes the agent's change across three scenes. The versions stay, every one can be chosen, and no passage names missing text.
