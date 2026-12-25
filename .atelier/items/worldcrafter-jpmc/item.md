---
schema: atelier.item
schema_version: 3
id: worldcrafter-jpmc
title: Add Relationship, EntityState, Etude/EtudeLink, Count.about, all registrations and sync trials
status: open
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-1tm3
- worldcrafter-kv1y
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:39:01.731Z
---

## Goal

Land the sync-safe, undo-safe **World Engine Schema v2** data layer (`Relationship`, `EntityState`, `Etude` + `EtudeLink`, `Count.about`), keeping `Membership` stored untouched, with all **9** mandatory registrations and full sync/combine trials.

See mission [architecture.md](../../missions/worldcrafter-4jvf/architecture.md) §§1, 2.2, and 3 for exact types, tagged keys, directional relationship roles, and cross-build update boundary.

Owes mission criteria 7 and 8:
- Add sync-safe, identity-keyed records:
  - `Relationship`: `{ id, from, to, kind, inverseKind?, note, since?, until? }` with normalized `kind`/`inverseKind` so asymmetric ties read grammatically from both ends.
  - `EntityState`: `{ id, subject, attribute, event?, value, note? }` with normalized canonical `attribute` (`heldBy`, `location`, `status` reserved) and **distinct tagged storage keys** (`entityState/<kind>/<id>/<attr>/baseline` vs `.../event/<encodedEventId>`) so an event literally named `"baseline"` never collides with initial state.
  - `Etude` (`{ id, title, summary, scope: "world" | "story", since?, until?, outcome?: "resolved" | "abandoned" }`, derived status only) + individual identity-keyed `EtudeLink` (`etudeLink/<etudeId>/<targetKind>/<targetId>`) tolerating orphan links when an Etude is concurrently deleted.
  - `Count.about?: Ref[]` (small whole-value array).
- Register every new kind across all **9** mandatory points: `story.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts` (`KINDS`), `sync/combine/merge.ts` (`TOGETHER`), `trash.ts` (`activeStory`), `commands.ts` (`removeEvent`), `wiki.ts` (article folding with target-wins deterministic collision rule), and read/query helpers (`render.ts`, `queries.ts`, `edit-report.ts`).
- Include round-trip & article-fold unit tests with BOTH a baseline `EntityState` and an event literally named `"baseline"`, plus orphan `EtudeLink` load tolerance.
- Run `bun scripts/combine-trial.ts` and extend `bun scripts/sync-builds-trial.ts` verifying: (a) pre-feature two-way interop with `405ec020` when untouched, and (b) clean fail-closed reload boundary on `405ec020` once Schema v2 records or `Count.about` are written, with lossless reopening on the updated build.

## Ready for review

The lead refines the checkable list once `worldcrafter-1tm3` and `worldcrafter-kv1y` land. It must verify all 9 registration points (including `undo/describe.ts`), the `"baseline"` event ID collision test, orphan `EtudeLink` tolerance, `combine-trial.ts`, extended `sync-builds-trial.ts`, `cd app && bun run check`, and `bun run build`.

## Scope

In: Schema v2 record definitions, parsers, commands, all 9 registrations, unit tests, and combine/cross-build sync trials.
Out: `worldStateAt` / `sceneWorldContext` / Co-author `write`/`read`/`search`/`Check scene` integration (`worldcrafter-nxmx`), Dossier & Etudes UI (`worldcrafter-gdym`), final evals (`worldcrafter-pq2y`), and bulk migrations of legacy `Fact` or `notes`.
