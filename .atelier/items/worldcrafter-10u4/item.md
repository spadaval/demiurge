---
schema: atelier.item
schema_version: 3
id: worldcrafter-10u4
title: Promote Beat to storyRecords with typed links, and add Event tags/location/canon, Scene reliesOn, and Etude trajectory
status: open
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:39.521Z
---

## Goal

Land the Walking Skeleton data layer for typed beats and executable-spec fields, keeping `blockId -> beatId` anchors in document annotations while promoting `Beat` definitions into `storyRecords` with full sync, Undo, Trash, and article-folding support.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Forks 1 and 4 and [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §§1, 2.1, and 3 for exact types, keys, legacy migration rules, and the mandatory 9-point registration checklist.

Owes mission criterion 2:
- Add `Beat` (`StoryRecordKind`: `"beat"`, key `beat/<encodedSceneId>/<encodedBeatId>`, `RefKind`: `"beat"` formatted as `beat:<sceneId>/<beatId>`) with plain-text fields (`name`, `summary`, `purpose`, optional `learns`, `holdsBack`, `outdated`) and optional typed spec fields (`depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `reliesOn`).
- Add `Scene.beats?: string[]` (ordered beat IDs, with deterministic fallback ordering for beats not listed in `scene.beats` after concurrent sync) and `Scene.reliesOn?: Ref[]`.
- Add optional `tags?: string[]`, `location?: Ref`, and `canon?: boolean` to `TimeEvent`, and optional `trajectory?: string` to `Etude`.
- Register every new kind and `Ref`-carrying field across all **9** mandatory points (`story.ts`/`refs.ts`/`timeline.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts`, `sync/combine/merge.ts`, `trash.ts`, `commands.ts`, `wiki.ts`, and read/query/render/edit-report helpers) without changing legacy Scratchpad `PROPOSAL_MUTATIONS` tool descriptions.
- Preserve untouched worlds (writing zero new kinds or fields until used) and implement lossless lazy migration in `passages-controller.ts` / `passages-model.ts`: read-only views project legacy `passage-beats:<documentId>` annotation beats seamlessly; first beat mutation migrates that scene's beats into `storyRecords` in one undoable transaction while keeping `anchors` (`blockId -> beatId | null`) in the document sidecar.
- Run `bun scripts/combine-trial.ts` (with deletions) and extend `bun scripts/sync-builds-trial.ts` against base `master` (`d2b622d0`) verifying pre-feature two-way interop and clean fail-closed reload boundary after new kinds/fields are written.

## Ready for review

- [ ] `Beat` (`StoryRecordKind`: `"beat"`, key `beat/<encodedSceneId>/<encodedBeatId>`, ref `beat:<sceneId>/<beatId>`), `Scene.beats`, `Scene.reliesOn`, `TimeEvent.tags`/`location`/`canon`, and `Etude.trajectory` are defined, parsed, validated, and command-backed in `story.ts`, `refs.ts`, `timeline.ts`, `commands.ts`, and `store.ts`.
- [ ] All 9 mandatory registration points are wired and unit-tested: `story.ts`/`timeline.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts` (`KINDS`, explicitly tested), `sync/combine/merge.ts` (`TOGETHER`), `trash.ts` (`activeStory`), `commands.ts` (scene/event/record deletion cascades + Undo round-trips), `wiki.ts` (article folding rewriting `Ref` fields in beats, `Scene.reliesOn`, and `TimeEvent.location`), and read/query/render/edit-report helpers. Legacy Scratchpad `PROPOSAL_MUTATIONS` descriptions remain untouched.
- [ ] Untouched worlds write zero new record kinds or new optional keys. Legacy `passage-beats:<documentId>` annotation beats project cleanly on read (zero writes) and migrate lazily into `storyRecords` on first beat edit while preserving `anchors` (`blockId -> beatId | null`) and `PassagePlugin` undo/redo of `reorderBeats`.
- [ ] Unit tests cover concurrent sync merges of beats and `Scene.beats`, orphan beat tolerance, article folding over beat/event/scene refs, Trash/restore of scenes with beats, and legacy-to-`storyRecords` migration round-trips.
- [ ] `bun scripts/combine-trial.ts` (ordinary and deletions) and extended `bun scripts/sync-builds-trial.ts` against `d2b622d0` pass, proving both untouched two-way interop and clean post-feature fail-closed reload + lossless reopen.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: Schema types, refs, commands, all 9 registration points, legacy beat lazy migration in `passages-controller.ts`, unit tests, and sync/combine trials.
Out: Engine roll-up into `worldStateAt`/`contradictions`/`trace`/Co-author (`worldcrafter-zdud`), Notion-style editor UI (`worldcrafter-vrfy`), `StoryRule` (`worldcrafter-dgiq`), and simulation tools (`worldcrafter-cwqk`).
