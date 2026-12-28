---
schema: atelier.item
schema_version: 3
id: worldcrafter-8xec
title: Add Event tags/location/canon, Scene reliesOn, and Etude trajectory with registrations and sync boundary
status: in_review
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A3b32e0af-a748-4a35-bbc1-0f90e496a977%3Adelegate-task%3A748978f3-1123-4cb0-af43-5b5acf9c335b
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T07:12:06.302Z
---

## Goal

Land the small, additive spec-extension fields on existing records ahead of the Beat migration so `TimeEvent`, `Scene`, and `Etude` carry the structured hooks needed by world rules, preconditions, and the Narrative Director, with zero impact on untouched worlds.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 4 and [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §§1, 2.1, and 3.

Owes mission criterion 2:
- Add optional `tags?: string[]`, `location?: Ref`, and `canon?: boolean` to `TimeEvent` (`app/src/time/timeline.ts`).
- Add optional `reliesOn?: Ref[]` (`Ref`-based prerequisites) to `Scene` and optional `trajectory?: string` (Fronts) to `Etude` (`app/src/story/story.ts`).
- Register these fields across all mandatory points: parsers, `store.ts`, `undo/references.ts`, `undo/describe.ts`, `sync/combine/merge.ts`, `trash.ts` (`activeStory`), `commands.ts` (deletion cascades + Undo round-trips), `wiki.ts` (article folding rewriting `TimeEvent.location` and `Scene.reliesOn`), read/query/render/edit-report helpers, and `agent/proposals.ts` (preserving complete legacy proposal tool definitions and untouched-world snapshots).
- Parameterize `app/scripts/sync-builds-trial.ts` by base reader version: retain existing `405ec020` boundary coverage AND add a `d2b622d0` boundary suite proving (a) untouched two-way interop (including new Scratchpad proposals on untouched worlds) and (b) clean fail-closed reload on `d2b622d0` once any new optional field is written, with lossless reopen on the updated build.

## Ready for review

- [x] `TimeEvent.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory` are defined, parsed, validated, and command-backed, and omitted completely from serialized records on untouched worlds.
- [x] All mandatory registration points cover the new fields: `story.ts`/`timeline.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts`, `sync/combine/merge.ts`, `trash.ts`, `commands.ts` (cascades + Undo), `wiki.ts` (article folding), read/query/render/edit-report helpers, and `agent/proposals.ts` (pending legacy proposal replays cleanly on the new build, and a new proposal in an untouched world reads cleanly on `d2b622d0`).
- [x] Parameterized `scripts/sync-builds-trial.ts` retains `405ec020` coverage and passes the new `d2b622d0` interop + fail-closed reload suite for every new field.
- [x] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: Additive optional fields on `TimeEvent`, `Scene`, and `Etude`, registrations, proposal replay tests, and parameterized `sync-builds-trial.ts`.
Out: `Beat` migration (`worldcrafter-10u4`), contradiction/engine wiring (`worldcrafter-zdud`), `StoryRule` (`worldcrafter-dgiq`), and UI changes.

## Report

An event can now have tags, a location and `canon`, a scene can say what it relies on, and an Etude can have a trajectory. Only commands and the story CLI set them so far. The co-author can neither read nor write them until `worldcrafter-zdud`.

**Older builds**

- A world that uses none of the fields is stored byte for byte as `d2b622d0` stores it. `spec-fields.test.ts` pins the hash of the lighthouse story's rows, also after edits that walk every event and scene. Clearing a field takes it out of the record again.
- A Scratchpad review staged by this build in such a world equals the one `d2b622d0` stages, except for its random IDs. `proposal-d2b622d0.json` was written by that build, and it also replays here.
- Reviews compare the tools they were offered exactly, so a wider `describeEvent` would have made every saved review unreadable. The fields have commands of their own instead: `setEventDetails` and `setSceneReliesOn`. `setEtude` takes the trajectory, because reviews never offer it.

**`sync-builds-trial.ts`, in headless Chrome**

- `--base 405ec020`, 1m29s: "4 times 405ec020 asked for an update, kept local writing and left the server intact. After updating, both devices and the server agreed."
- `--base d2b622d0`, 1m50s: "5 times d2b622d0 asked for an update, kept local writing and left the server intact. After updating, both devices and the server agreed." It runs once for each field.
- Both also passed the older two-way part: "Both builds kept one world the same".
- A review never syncs, because agent records stay on the device that wrote them. So the trial makes one with this build and then goes back to `d2b622d0` in the same browser: "The other build opened a Scratchpad review this build made and took it in." `405ec020` was offered other tools and refused such reviews before this change, so it isn't tried there.

**Checks**

- `bun run check`: "6587 pass, 0 fail. Ran 6587 tests across 270 files", in 5m8s, with the type check and Biome clean.
- `bun run build`: "✓ built", exit 0.

**What the plan's list of registration points missed or misnamed**

- `story/write.ts` and `withFields` in `app/etudes-model.ts` save a whole Etude, so the co-author or the Etude form would have dropped a trajectory without a word. Both keep it now.
- `agent/proposal-plan.ts` guards what a scene links to. It now guards `reliesOn`, only on scenes that have it.
- `story/scenes.ts`, `story/tools.ts`, `app/story-words.ts` and the CLI (`scripts/story.ts`) needed the fields too.
- Folding rewrites refs in `redirectArticle` in `commands.ts`. `wiki.ts` calls it and needed no change.
- `store.ts` and `sync/combine/merge.ts` needed no code. Rows are whole records, and each field merges on its own. Tests cover both.
- History's names for fields are in `LABELS` in `describe.ts`. `KINDS` names records. `recordsToStory` is called `storyFromRecords`.
- `trace.ts` gets the fields through `touches.ts`.
- `Ref` moved to `story/ref.ts`, because `timeline.ts` can't import `story.ts` without a cycle.

**Known limits**

- If two devices change the same scene's `reliesOn` while apart, one list stays and the other is listed as a conflict, as `reveals` does. The same goes for an event's tags.
- `set-etude` replaces the whole Etude, so leaving out `--trajectory` clears it, as with `--outcome`.
- `scene-evidence.ts`, `learning.ts`, `context/gather.ts` and the app's pages don't use the fields yet.
