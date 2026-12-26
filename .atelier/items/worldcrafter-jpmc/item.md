---
schema: atelier.item
schema_version: 3
id: worldcrafter-jpmc
title: Add Relationship, EntityState, Etude/EtudeLink, Count.about, all registrations and sync trials
status: building
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-1tm3
- worldcrafter-kv1y
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-jpmc-r1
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

- [ ] Sync-safe, identity-keyed Schema v2 records are defined, parsed, and exposed via story commands while keeping `Membership` stored untouched:
  - `Relationship` (`StoryRecordKind`: `"relationship"`, key `relationship/<id>`, `{ id, from, to, kind, inverseKind?, note, since?, until? }` with normalized `kind`/`inverseKind`);
  - `EntityState` (`StoryRecordKind`: `"entityState"`, tagged keys `entityState/<subjectKind>/<subjectId>/<normalizedAttribute>/baseline` vs `.../event/<encodedEventId>`, `{ id, subject, attribute, event?, value, note? }` with `normalizeStateAttribute` canonicalizing reserved `heldBy`/`location`/`status`);
  - `Etude` (`StoryRecordKind`: `"etude"`, key `etude/<id>`, `{ id, title, summary, scope: "world" | "story", since?, until?, outcome?: "resolved" | "abandoned" }`, derived status only) and individual identity-keyed `EtudeLink` (`StoryRecordKind`: `"etudeLink"`, key `etudeLink/<etudeId>/<targetKind>/<targetId>`, `{ etudeId, target }`, tolerating orphan links when an Etude is concurrently deleted);
  - `Count.about?: Ref[]` (small whole-value array).
- [ ] All 4 new kinds and `Count.about` are registered across every point of the mandatory 9-point checklist: `story.ts`, `store.ts` (`STORY_RECORD_KINDS`, `storyToRecords`, `recordsToStory`), `undo/references.ts`, `undo/describe.ts` (`KINDS`, explicitly tested), `sync/combine/merge.ts` (`TOGETHER`), `trash.ts` (`activeStory`), `commands.ts` (`removeEvent` cascade + Undo round-trip), `wiki.ts` (article folding rewriting `Ref` fields with target-wins deterministic collision rule appending dropped source value to `note`), and read/query helpers (`render.ts`, `queries.ts`, `edit-report.ts`). Untouched worlds write no new kinds or `Count.about`.
- [ ] Unit tests cover round-trips and article folding when BOTH a baseline `EntityState` (`.../baseline`) AND an event literally named `"baseline"` (`.../event/baseline`) exist on the same `(subject, attribute)`, plus orphan `EtudeLink` load tolerance and concurrent sync merges.
- [ ] `bun scripts/combine-trial.ts` (with deletions too) and extended `bun scripts/sync-builds-trial.ts` against `405ec020` verify: (a) pre-feature two-way interop when untouched, and (b) clean fail-closed reload boundary on `405ec020` once Schema v2 records or `Count.about` are written, with lossless reopening on the updated build.
- [ ] `cd app && bun run check`, `bun run build`, and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: Schema v2 record definitions, parsers, commands, all 9 registrations, unit tests, and combine/cross-build sync trials.
Out: `worldStateAt` / `sceneWorldContext` / Co-author `write`/`read`/`search`/`Check scene` integration (`worldcrafter-nxmx`), Dossier & Etudes UI (`worldcrafter-gdym`), final evals (`worldcrafter-pq2y`), and bulk migrations of legacy `Fact` or `notes`.
