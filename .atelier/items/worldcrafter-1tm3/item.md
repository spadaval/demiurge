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

Make story time scannable, hierarchical, and directly editable on the World Timeline and Event pages, built directly in the Obsidian & Bone visual system (`worldcrafter-o645`).

Owes mission criteria 4 and 8:
- Add singleton `EraConfig` (`app/src/story/`, `app/src/time/`) parsing and formatting custom named eras (`direction: "backward" | "forward"`, `epoch`, optional `present`) over existing numeric `Position` values with zero position migration, registered in `story/store.ts`, `undo/references.ts`, `sync/combine/merge.ts`, and `write`.
- Add optional acyclic `parentEventId?: EventId` on `TimeEvent` (`app/src/time/timeline.ts`), compiled as containment in chronology (while keeping `during` constraints for overlapping spans) and reparented safely on `removeEvent` (`app/src/story/commands.ts`).
- Rebuild `planning-timeline.tsx` as an Era-grouped fractal Timeline spine (expand/collapse nested `parentEventId` children, inline dating, drag-to-order rewriting only affected adjacent `before` constraints) plus a wide-screen scannable Table view (hidden on Fold/narrow widths so zero horizontal scroll occurs).
- Replace the read-only event view in `record-page.tsx` with a single unified **Event Editor** (docked `.side-panel` on wide screens beside the Timeline; full page on Fold and deep links) with inline-editable When, Parent Event, Summary, Participants, Causality, Accounts, Scenes, and computed `"What changes here"` (replacing `"Touched by"`).
- Stop flagging backstory events without linked scenes as `event_unreferenced` gaps.

## Ready for review

The lead refines the checkable list once `worldcrafter-o645` lands. It must verify `EraConfig` parse/format round-trips, acyclic `parentEventId` validation and `removeEvent` reparenting, `undo/references.ts` and sync round-trips, zero `"Touched by"` or backstory `event_unreferenced` noise, `bun run check`, `bun run build`, and `bun run shots` on 4K and Z Fold.

## Scope

In: `EraConfig`, `TimeEvent.parentEventId`, Era-grouped fractal Timeline + wide-screen Table, unified docked/page Event Editor, `"What changes here"` over existing anchors, deleting `"Touched by"` and backstory `event_unreferenced` nags, and updating `write` for `eraConfig` / `parentEventId`.
Out: Etude filter on Timeline (`worldcrafter-jpmc`), Entity Dossier redesign (`worldcrafter-31xw`), and Schema v2 records (`Relationship`, `EntityState`, `Etude`).
