---
schema: atelier.item
schema_version: 3
id: worldcrafter-yx9v
title: The agent edits prose directly, and one Undo takes it back
status: building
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

- [ ] The agent can read a scene, or an article that has prose, as blocks with IDs, including typing not saved yet in an open editor. Today it gets prose without IDs and only for what it was first sent.
- [ ] The agent can replace, insert and delete blocks in scenes and in articles that have prose, naming blocks by ID. Unchanged text inside a replaced block keeps its marks and links.
- [ ] Edits apply without an accept step. One request is one change, and one Undo reverses it across every document it touched (worldcrafter-cphx).
- [ ] Edited paragraphs carry the mark in decision 11, which leads to the request and can be dismissed. They are not wrapped in an AI segment.
- [ ] If the text changed since the agent read it, including unsaved typing in an open editor, that edit isn't applied. The agent is told, and can read again and retry.
- [ ] An open document updates in place without losing typing, the cursor or a running generation.
- [ ] Block IDs stay unique and passage alternatives, beats, citations and Talk passages on untouched text stay attached. Writer notes (`[[ ]]`) are never sent, and an edit doesn't lose them.
- [ ] The Scratchpad, anything in Trash and inactive alternatives can't be read or edited this way.
- [ ] The agent edits prose only when the writer asked for a change to the text. A scripted test shows that questions and planning requests leave prose alone.
- [ ] A test asks for a change across three scenes with a simulated model, then undoes it after the writer has edited one of them.
- [ ] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md, DESIGN.md and `docs/rebuild/story-agent.md` describe it.
- [ ] `cd app && bun run check` passes.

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
