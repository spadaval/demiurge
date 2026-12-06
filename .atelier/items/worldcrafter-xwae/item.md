---
schema: atelier.item
schema_version: 3
id: worldcrafter-xwae
title: Migrate Manuscript rail, scene creation, and default layers onto the unified story store
status: approved
mission: worldcrafter-ux8o
labels:
- architecture
- story
- layers
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A411c46af-f76b-43f5-a7a7-a2527583970a%3Adelegate-task%3Aef2ffcf5-e402-4040-ad51-bb619d3297ff
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.308964765Z
---

## Goal

Eliminate the `?demo`-vs-real-world seam so real worlds (without `?demo`) render books, chapters, scenes in reading order, chronology spark, and live bible-backed apparatus layers directly from `app/src/story/`, and creating a scene creates a bible-linked `Scene` + Plate document rather than an unlinked loose document.

## Done when

- [x] `app/src/app/manuscript.ts` derives books, chapters, reading order, and chronology spark from `Story.scenes` (via `bible.state`) instead of legacy `loadOutline`, while gracefully showing unlinked loose documents separately.
- [x] Creating a new scene from the workspace creates both a Plate `StoredDocument` and a linked `Scene` record in `Story.scenes` (rolling back cleanly if either write fails), immediately appearing in reading order in a fresh real world.
- [x] `app/src/app/main.tsx` wires real worlds to live bible-backed layers (`app/src/layers/bible.ts`) rather than an empty `layerSource`.
- [x] `app/src/layers/state.ts` (and `shell.tsx` / `gloss.tsx`) does not default `Speakers` on for scenes that have zero speaker annotations, while preserving Paint-Only 0 px prose reflow (`bun run measure:layers`).
- [x] `app/scripts/measure-layers.ts` picks a free debugging port and a per-run Chrome profile directory instead of the fixed port `9333` and `/tmp/demiurge-measure`, so two checkouts can measure at the same time.
- [x] Unit and app tests cover real-world (non-demo) scene creation, reading order, and layer defaults; `cd app && bun run check` passes.

## Scope

In: `app/src/app/manuscript.ts`, `app/src/app/main.tsx`, `app/src/layers/state.ts`, scene creation command, and tests. Out: IDE stacked sidebar & split-pane redesign (`worldcrafter-ejbb`) and `?demo` seed rewrite (`worldcrafter-q2z9`).

## Report

Real (non-demo) worlds now have a reading order. **New scene** in the Manuscript rail writes a Plate document and a bible `Scene` whose prose it is, in one `StorageAdapter.batch`, and the rail, chronology spark, stamp and bible apparatus follow the bible from then on. Commit `2cf265d`.

**The premise of the `main.tsx` line was partly stale.** The bible's apparatus already reached real worlds: `gloss.tsx` and `shell.tsx` read `bibleScene(bible.state…)` directly, whatever the `layerSource`. Real worlds showed nothing because no document was ever a bible scene's prose. Scene creation fixes that. `layerSource` only carries speakers, time expressions and subtext from the bookkeeping pass (worldcrafter-8agg), which isn't built, so a real world still passes an empty `createLayerSource()`. `main.tsx` now says so in a comment. The app test "a scene with no speakers starts with no layer on; the bible's apparatus is live" proves it end to end with an empty source.

What changed:
- `app/src/app/manuscript.ts`: `manuscriptView(story, chronology)` builds books and chapters from `Story.scenes` in telling order. A run of scenes naming one book is a book; within it, a run naming one chapter is a chapter. Scenes are numbered `chapter.scene`, or just `1, 2, 3` in a book with no chapters, under the heading "Reading order". A scene with no `documentId` gets no row. Time is the scene's latest placed bible event (`sceneNow`), falling back to the older timeline's scene event. The manuscript subscribes to `bible.state`, so commands, the inspector and the agent update the rail at once. It no longer calls `loadOutline`. `time/store.ts` still reads the outline for its own validation, and `manuscript.timeline` stays because generation reads it.
- `app/src/story/store.ts`: `addSceneWithDocument(storage, document)` adds the scene with the document's ID and title, links it, and continues the last scene's book and chapter. It writes the document and the story records in one batch. `saveNow` takes the extra writes.
- `app/src/app/rail.tsx`: **New scene** replaces **New document**. Documents that are neither a scene's prose nor a world entry are listed under "Not in the manuscript". "Speaking in this scene" is hidden when the scene has no speakers. No UI creates loose documents any more; `workspace.commands.createDocument` remains.
- `app/src/layers/{model,state}.ts`, `shell.tsx`, `gloss.tsx`: `LayerState.on` is `null` until the writer toggles a global layer. Until then a scene shows `defaultLayers(hasSpeakers)`: Speakers where speakers are marked, nothing otherwise. The first global toggle turns the scene's defaults into the writer's choice. Stored states from older builds hold `on` and are read as a choice already made. `DESIGN.md`'s "Default state" line says this.
- Scene names (rounds 1 to 3, by the lead's ruling after the round cap): a linked scene's name is `Scene.title`, stored once (`architecture.md` §5). My two-way sync, `scene-names.ts`, is removed. The title field of a scene's prose reads `Scene.title` from `bible.state` and renames with `updateScene`: one write through the story queue. A failed write is shown under the field and no other view takes the name. A loose document's title field renames the document as before (`manuscript.rename`). Tab labels, the rail, mention names (`useDocumentName` in `app/src/app/names.ts`) and the agent's prose listing (`stored-prose.ts`) name a linked document by its scene (`sceneOfDocument` in `story/scenes.ts`). A story command writes no document. In round 4 I wrote the scene's name onto the document when a scene was removed, unlinked or relinked. On the lead's ruling, that transfer is removed: it loaded and rewrote the whole document, so prose saved in between was overwritten (4-ya3w.2). The draft keeps its last stored title until worldcrafter-mxoa. Every rename goes through the story queue; the equality checks in `manuscript.rename` and the title field are gone (4-ya3w.4). The title field takes a saved name only when the writer hasn't typed since their last commit, and not when an earlier rename lands while a later one is queued (4-ya3w.3). App tests cover: a rename through the title field, then a reload (rail, tab, field and `refLabel` agree); a rename through the bible; two overlapping renames with the first story batch held, ending on the newer name; a failed rename, shown and then saved on a later try; newer typing kept while an earlier rename lands; renaming back to the shown name while a rename is held, through both the service and the field; and removing a scene, which leaves its prose as a draft. A store test holds a `removeScene` batch while the prose saves, and checks that no document is written and the text survives.
- `app/scripts/measure-layers.ts`: Chrome runs with `--remote-debugging-port=0` and a `mkdtemp` profile; the script reads the port from `DevToolsActivePort` and removes the profile afterwards. Two runs at once both passed: 9 toggles, slowest 32 ms, 0 px prose movement. `bun run measure:layers` after the final build reported the same.
- `app/src/demo/ninefold-story.ts`: the demo's bible scenes now name `Book One` and `Chapter I`–`V`, so the demo rail keeps "Book One · reading order" and "4.2". It still seeds the legacy outline; worldcrafter-q2z9 removes that.

Tests: `src/app/manuscript.test.ts` covers grouping, numbering, scenes without prose, bible time against timeline fallback, and flashbacks. `src/story/store.test.ts` covers `addSceneWithDocument`: order, inherited chapter, a failed batch leaving neither record, and a refused duplicate. `src/app/manuscript.app.test.tsx` covers a fresh real world: New scene twice, loose drafts, a failed write rolling back with the error shown, layer defaults and live bible apparatus, and the demo rail. `src/layers/model.test.ts` covers the new defaults. `cd app && bun run check` passes with 1811 tests. In round 4 I wrongly reported that it passed: Biome's import ordering had failed. Its last lines in round 5:

```
$ tsc --noEmit && biome check && bun test
Checked 254 files in 264ms. No fixes applied.
 1811 pass
 0 fail
 226852 expect() calls
Ran 1811 tests across 90 files. [55.50s]
```

`bun run build && bun run measure:layers` in round 5: 9 toggles, slowest click-to-paint 32.2 ms, largest prose movement 0 px. Its React act() warnings all come from `generate.app.test.tsx` and are the same on master (worldcrafter-d93c).

### Responses

- 1-okp5.1: fixed in 06701c8ef14b398eaf70f8782d7b85a9d576f514
- 2-cc9v.2: fixed in d1cf4a90b62fe6c7970151e6e76b784514be4262
- 3-atqa.2: fixed in 6b609407978e1f1b64f39ed8f15ed812fd3349ce
- 4-ya3w.2: fixed in 926574dbca447cff198a7b0b4a9dbb0f789d8871
- 4-ya3w.3: fixed in 926574dbca447cff198a7b0b4a9dbb0f789d8871
- 4-ya3w.4: fixed in 926574dbca447cff198a7b0b4a9dbb0f789d8871
- 5-kde9.4: fixed in 33291c2866dfc4e8ec25d2db34b2cb155bb9404a
