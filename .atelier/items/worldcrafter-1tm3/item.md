---
schema: atelier.item
schema_version: 3
id: worldcrafter-1tm3
title: Add EraConfig, fractal Event parentEventId, registrations, sync cycle rule and write support
status: open
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-4c92
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:38:59.450Z
---

## Goal

Walking skeleton for structured time: add singleton `EraConfig` and optional fractal `TimeEvent.parentEventId` cleanly through storage, chronology, sync, undo, Trash, `removeEvent`, and `write`—starting strictly after `worldcrafter-4c92` so the pre-change eval baseline is captured first.

See mission [architecture.md](../../missions/worldcrafter-4jvf/architecture.md) §§1, 2.1, and 3 for exact types, deterministic sync cycle-breaking, and cross-build compatibility boundary.

Owes mission criteria 4 and 8:
- Add singleton `EraConfig` (`{ eras: Era[] }`) with a pure parse/format layer over existing numeric `Position.start` / `Position.end` (zero migration of stored positions).
- Add optional `parentEventId?: EventId` on `TimeEvent` (`app/src/time/timeline.ts`): local commands reject invalid/cyclic parents (`eventWithin`), `removeEvent` reparents children to the removed event's parent (or root), and chronology compiles valid `parentEventId` edges as implicit `during` containment while preserving explicit `during` constraints for overlapping spans.
- Implement deterministic sync cycle-breaking & missing-parent tolerance (`resolveEventHierarchy`): `storyFromJson`/`storyFromRecords` never refuse a world with a synced cycle (`A→B` + `B→A`) or dangling parent; cycles break deterministically at the lexicographically largest `EventId` (surfacing a non-blocking `TimelineProblem`), and missing parents act as roots. Test both merge orders, concurrent delete vs reparent, and Undo after sync.
- Register `eraConfig` and `parentEventId` across all applicable points of the 9-point checklist (`story.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts`, `sync/combine/merge.ts`, `trash.ts`, `commands.ts`, read/query/render/inspect, and `write`).
- Extend `app/scripts/sync-builds-trial.ts` to verify BOTH cross-build paths: (a) an old build (`405ec020`) and this build interoperate both ways while no `eraConfig`/`parentEventId` is written, and (b) once this build writes `eraConfig` or `parentEventId`, the old build fails closed cleanly with the reload prompt without corrupting server data and reopens cleanly on the updated build.

## Ready for review

The lead refines the checkable list once `worldcrafter-4c92` lands. It must verify `EraConfig` parse/format round-trips, `resolveEventHierarchy` cycle-breaking in both merge orders + delete vs reparent + Undo after sync, all registration points including `undo/describe.ts`, extended `sync-builds-trial.ts`, `cd app && bun run check`, and `bun run build`.

## Scope

In: `EraConfig`, `TimeEvent.parentEventId`, chronology containment, `resolveEventHierarchy` sync cycle-breaking, all registrations, `write`/`read` support, and extended cross-build sync trial.
Out: Timeline UI (`worldcrafter-8kq9`), Event Editor UI (`worldcrafter-syza`), Entity Dossier (`worldcrafter-31xw`), and Schema v2 records (`worldcrafter-jpmc`).
