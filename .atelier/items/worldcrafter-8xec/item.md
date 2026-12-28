---
schema: atelier.item
schema_version: 3
id: worldcrafter-8xec
title: Add Event tags/location/canon, Scene reliesOn, and Etude trajectory with registrations and sync boundary
status: building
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

- [ ] `TimeEvent.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory` are defined, parsed, validated, and command-backed, and omitted completely from serialized records on untouched worlds.
- [ ] All mandatory registration points cover the new fields: `story.ts`/`timeline.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts`, `sync/combine/merge.ts`, `trash.ts`, `commands.ts` (cascades + Undo), `wiki.ts` (article folding), read/query/render/edit-report helpers, and `agent/proposals.ts` (pending legacy proposal replays cleanly on the new build, and a new proposal in an untouched world reads cleanly on `d2b622d0`).
- [ ] Parameterized `scripts/sync-builds-trial.ts` retains `405ec020` coverage and passes the new `d2b622d0` interop + fail-closed reload suite for every new field.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: Additive optional fields on `TimeEvent`, `Scene`, and `Etude`, registrations, proposal replay tests, and parameterized `sync-builds-trial.ts`.
Out: `Beat` migration (`worldcrafter-10u4`), contradiction/engine wiring (`worldcrafter-zdud`), `StoryRule` (`worldcrafter-dgiq`), and UI changes.
