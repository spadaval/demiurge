---
schema: atelier.item
schema_version: 3
id: worldcrafter-jpmc
title: Add Relationship, EntityState, Etude/EtudeLink, Count.about, worldStateAt resolver and verb-first living dossiers
status: open
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-1tm3
- worldcrafter-kv1y
- worldcrafter-31xw
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:39:01.731Z
---

## Goal

Deliver the computable **World Engine Schema v2** (`Relationship`, `EntityState`, `Etude` + `EtudeLink`, `Count.about`), the pure `worldStateAt(story, eventId)` resolver, verb-first living transitions on Scroll-Driven Entity Dossiers, the Etudes view, lazy deterministic `notes`→Plate conversion, narrowed `Check scene` targets, and time-accurate spoiler-free scene context slips—resolving `worldcrafter-khao` additively with zero bulk migrations.

See mission [architecture.md](../../missions/worldcrafter-4jvf/architecture.md) §§2–5 and [design.md](../../missions/worldcrafter-4jvf/design.md) §§4–5 for exact record shapes, mandatory registrations, and verb-first copy.

Owes mission criteria 7 and 8:
- Add sync-safe, identity-keyed records (`Relationship`, `EntityState` with normalized attributes & reserved `heldBy`/`location`/`status` & optional baseline `event`, `Etude` with derived status & clean two-clock `scope`, `EtudeLink` keyed as `etudeLink/<etudeId>/<targetRef>`, and `Count.about`), keeping `Membership` stored and unified with `Relationship` in UI & `write`.
- Register every new kind across `story.ts`, `store.ts`, `undo/references.ts`, `sync/combine/merge.ts` (`TOGETHER`), `trash.ts` (`activeStory`), `commands.ts` (`removeEvent`), and `wiki.ts` (article folding with deterministic target-wins collision rule), verified via `bun scripts/sync-builds-trial.ts` and `bun scripts/combine-trial.ts`.
- Implement pure `worldStateAt(story, eventId)` in `app/src/story/world-state.ts` (keyed by `EventId`, explicitly reporting `uncertain` on unordered state, computing inverse `heldBy` inventory).
- Wire **verb-first predicates** (`obtained`, `joined`, `relocated`, `worsened`, `learned`, `pursuing`, `bonded`, `entered`/`resolved`) onto the Scroll-Driven Entity Dossier and Event Editor's `"What changes here"` (zero `Key: Value` / `Holding:` / `always` / `from` / `until` spam).
- Add the **Etudes view** (replacing `Cast`'s World lens slot; World/Story scope & derived Active/Dormant/Ended filters; orphan & colliding drives) and **Etude filter** on the Timeline & Event Editor.
- Implement lazy deterministic `notes` → Plate body conversion on first edit (deterministic document & block IDs from `articleRef`), update `write` and `Check scene` (in whichever location is active after `worldcrafter-qltf`) to target the narrowed typed kinds instead of catch-all `Fact`, feed time-accurate state into scene context slips, and verify improved structural contradiction detection in a before/after continuity eval.

## Ready for review

The lead refines the checkable list once `worldcrafter-1tm3`, `worldcrafter-kv1y`, and `worldcrafter-31xw` land. It must verify all 7 registration points, `sync-builds-trial.ts` and `combine-trial.ts`, `worldStateAt` unit tests (including partial-order uncertainty and orphan `EtudeLink` tolerance), deterministic concurrent `notes`→Plate conversion tests, verb-first Dossier & Etudes screenshots on 4K and Z Fold, before/after continuity eval results, `bun run check`, and `bun run build`. Once merged, the lead closes `worldcrafter-khao` as resolved.

## Scope

In: Schema v2 records & commands, all 7 Sync/Undo/Trash/fold registrations, `worldStateAt`, verb-first Dossier & Event transitions, Etudes view & Timeline filter, lazy deterministic `notes`→Plate conversion, `write` & `Check scene` updates, scene context slips, and before/after continuity eval.
Out: Destructive bulk migration of legacy `Fact` or `notes` records, Worldlines branching workflow (deferred until `worldcrafter-9xrl`), Interactive Fiction multi-canon scene graphs (`worldcrafter-okm8`), and visual node/flow canvases.
