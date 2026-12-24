---
schema: atelier.item
schema_version: 3
id: worldcrafter-szwu
title: Say who is in the next scene and what happens in it before it is written
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 665bfe62-a191-48a8-8882-ac5db44dfd96
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T01:14:20.667Z
---

## Goal

The writer should be able to direct the next scene as closely as they like before it is written, in the one box at the end of the manuscript: a title alone, or also who is in it and what happens in what order. Sumeet wants no separate director mode ("it would be possible to approach this from multiple angles"), and wants the page as simple as a story tree's. This is the second step after worldcrafter-ab2l.

## Ready for review

- [x] In "What happens next", the first line is the scene and each further line is a beat. Write adds the scene with its beats and writes them in order, each after the last. With no beats it writes the scene from its name, as before.
- [x] People the words name are put in the scene, by whole name, alias or an unshared first name, and shown under the field. The writer can take each out, and add other people and things earlier scenes set up and nobody used.
- [x] Only add makes the scene with its beats and links, writes nothing and needs no model.
- [x] Undo stops the beats still to be written, moves the scene to Trash and goes back.
- [x] An idea can be put in the field and changed before it is written.
- [x] Nothing but the field and Suggest shows until something is typed.
- [x] A scene with text under the caret is never treated as one still to be written (worldcrafter-ab2l, round 2's deferred finding).
- [x] `bun run check`, the seven Chrome checks, and `bun run shots` at 1440x900 and 390x844 pass.

## Scope

- `app/src/app/`: `what-next.ts`, `next-scene.tsx`, `scene-creation.ts`, `story-tree.css`; `addSceneWithDocument` in `app/src/story/store.ts`, `threads.ts`, and `app/src/context/builder.ts`.
- Not how a beat is written, or what a scene stores. Edits carrying over between beats and text come next.

## Report

- The scene, who is in it and what it pays off are saved together, in one change. Beats are saved just after, by the same code that adds one by hand.
- Beats are written by the existing "Draft unwritten beats", one request for each.
- What is typed stays with the scene before until the tab closes, so Undo gives it back.
- Checked: `bun run check` (5,280 tests), the seven Chrome checks, and 130 shots at 1440x900 and at 390x844, one of them new for a planned scene. `check:story-trees` failed once on its time limit (126 ms for a row step) with other work on the machine, and passed alone (19 ms).
- Undo ends the whole run of beats, also while a finished one is being put in the page. The test presses it at that moment, and fails without the fix.
- An idea's pencil goes once the writer has typed a plan of their own, so it can't replace one.
- Who was added or taken out is dropped with the plan it was chosen for: when the field is emptied, an idea replaces its text, or an edit keeps less than half of it.
- The two deferred findings are fixed too: a second press while the scene is being added does nothing, and a person an earlier scene set up can be paid off without being put in the scene.
- Not tried with a real model.
- Review is by Opus 5.6, as Sumeet asked for this work.

### Responses

- 1-cueh.1: fixed in 0bf462c520c48009a95bd6076d02af76038e86f5
- 1-cueh.2: fixed in 0bf462c520c48009a95bd6076d02af76038e86f5
- 1-cueh.3: fixed in 0bf462c520c48009a95bd6076d02af76038e86f5
