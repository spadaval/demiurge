---
schema: atelier.item
schema_version: 3
id: worldcrafter-10u4
title: Promote Beat to storyRecords with typed links, legacy migration, and History/Undo/Sync support
status: building
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-8xec
implementers:
- thread:delegated-task:command%3Amcp%3A12ac496d-f9e9-4edb-8d9f-1595a8f8f0a5%3Adelegate-task%3A7995f166-65c3-46bb-a98e-81a4298e7b0f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:39.521Z
---

## Goal

Promote `Beat` from untyped `annotations` into first-class typed `storyRecords` (`beat/<encodedSceneId>/<encodedBeatId>`, `Scene.beats`) while keeping `blockId -> beatId` anchors in `passage-beats:<documentId>` and preserving full History restoration, cross-collection Undo, item-by-item sync merge, Co-author `editProse`, and lossless legacy migration across open and closed scenes.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 1 and [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §§1, 2.2, and 3.

Owes mission criterion 3:
- Define `Beat` (`StoryRecordKind`: `"beat"`, ref `beat:<sceneId>/<beatId>`) with plain fields (`name`, `summary`, `purpose`, optional `learns`, `holdsBack`, `outdated`), optional `flashback?: boolean`, and optional typed refs (`depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `reliesOn`), plus `Scene.beats?: string[]`.
- Register `beat` and `Scene.beats` across all **9** core points AND every Beat-specific History/Undo/Sync consumer:
  - `undo/undo.ts:1732` (`beatsBack` checks scene-scoped `storyRecords` beats + legacy parts so restored paragraphs reattach cleanly without cross-scene ID collision or deleted-beat reattachment).
  - `undo/undo.ts:404` (`isEmptyPassages` treats non-empty `anchors` as non-empty even with `beats: []`).
  - `storage/change-log.ts:470-510` (continues splitting `anchor:<blockId>` when `beats: []`), `undo/plan.ts:446-451` (cross-collection beat + anchor undo coupling), `undo/describe.ts:383,438`, `undo/agreed.ts:180`.
  - `sync/combine/merge.ts` (item-by-item list merge for `Scene.beats` on `kind === "scene"`, matching `mergeSceneOrder`).
  - `agent/prose-tools.ts:451-523` (keep `{ version: 1, beats: [], anchors }` compatible so `editProse` never drops anchors).
  - `workspace/document-session.ts:94` (`SidecarWrites` / atomic `BatchWrite` saving `Scene.beats` alongside document + annotations on Ctrl+Z / Redo after `reorderBeats`).
  - `agent/proposals.ts:245-262` (`proposalSnapshot` omits empty `beats` array; legacy tool definitions unchanged).
- Implement shared `app/src/story/beats-migration.ts`:
  - Pure `mergeLegacyAnnotationBeats(story, annotations, tombstones)` read projection used across all readers so existing worlds' beats are immediately visible without writing on read.
  - Shared `ensureSceneBeatsMigrated(storage, sceneId)` invoked by EVERY beat-writing path (open editor, closed-scene Co-author write, simulation accept, commands) inside the same atomic batch, checking `storyRecords` tombstones so deletions never resurrect across offline sync.
- Update `app/src/sync/combine/trial-steps.ts` to exercise migrated `storyRecords` beats, `Scene.beats`, and anchors; update `docs/rebuild/history.md` and `docs/rebuild/sync.md`; run `combine-trial.ts` sweeps (zero new failures beyond pre-existing `worldcrafter-dgc0` seed 986, explicitly documented) and extended `d2b622d0` `sync-builds-trial.ts`.

## Ready for review

- [ ] `Beat` (`StoryRecordKind`: `"beat"`, key `beat/<encodedSceneId>/<encodedBeatId>`, ref `beat:<sceneId>/<beatId>`) and `Scene.beats` are defined, parsed, validated, command-backed, and omitted on untouched worlds.
- [ ] All 9 core registration points plus History/Undo/Sync/prose-tools registrations are wired and unit-tested: `undo/undo.ts` (`beatsBack` paragraph restore with live beat, deleted beat, and two scenes sharing a beat ID; `isEmptyPassages` with `beats: []`), `undo/plan.ts` (one Undo covering beat + anchors across collections), `storage/change-log.ts`, `undo/describe.ts`, `undo/agreed.ts`, `sync/combine/merge.ts` (item-by-item `Scene.beats` merge), `agent/prose-tools.ts` (`editProse` preserving anchors on migrated scenes), `workspace/document-session.ts` (atomic `Scene.beats` + blocks save on reorder/Ctrl+Z), and `agent/proposals.ts` (`proposalSnapshot` + legacy proposal replay on new build and untouched-world proposal on `d2b622d0`).
- [ ] Shared `beats-migration.ts` read projection and atomic `ensureSceneBeatsMigrated` write path are tested across: (a) reading a closed legacy scene without writes, (b) writing a new beat to a closed legacy scene without hiding old beats, (c) open-session migration, (d) offline concurrent migration + legacy edit/delete in both sync orders without resurrecting deleted beats, and (e) reopen + Undo preserving beats, order, and anchors.
- [ ] `trial-steps.ts` exercises migrated beats, `Scene.beats`, and anchors; `combine-trial.ts` (80-step ordinary and deletion sweeps `1..1000` plus targeted beat-migration trials) passes with zero new failures (documenting pre-existing `worldcrafter-dgc0` seed 986 explicitly); `sync-builds-trial.ts` verifies `d2b622d0` interop and fail-closed reload for `beat` and `Scene.beats`.
- [ ] `docs/rebuild/history.md` and `docs/rebuild/sync.md` document cross-collection beat/anchor history and `Scene.beats` merging.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `Beat` & `Scene.beats` schema, 9 core registrations, History/Undo/Sync/document-session/prose-tools/proposals wiring, shared legacy migration, `history.md`/`sync.md` updates, and sync/combine trials.
Out: Ordered beat engine roll-up/contradictions/Co-author (`worldcrafter-zdud`), Notion-style Plate editor UI (`worldcrafter-vrfy`), and `StoryRule` (`worldcrafter-dgiq`).
