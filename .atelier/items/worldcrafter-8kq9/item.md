---
schema: atelier.item
schema_version: 3
id: worldcrafter-8kq9
title: Rebuild World Timeline as Era-grouped fractal spine and wide-screen Table
status: open
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-o645
- worldcrafter-1tm3
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:54:37.898Z
---

## Goal

Replace the flat alphabetical `Timeline` list (`app/src/app/planning-timeline.tsx`) with an **Era-grouped fractal spine** and **wide-screen Table** built directly in the Obsidian & Bone visual system (`worldcrafter-o645`) on top of `EraConfig` and `TimeEvent.parentEventId` (`worldcrafter-1tm3`).

See mission [design.md](../../missions/worldcrafter-4jvf/design.md) §2 for layout, responsive rules, and anti-slop discipline.

Owes mission criteria 4 and 8:
- Group events strictly by **Era** (from `EraConfig`, plus `"Unplaced"` for undated events), displaying tabular monospace era coordinates (`--time`).
- Support expanding and collapsing fractal child events (`parentEventId`) inline along a `1px` vertical rail with quiet nested counts (`3 nested`), surfacing any sync-broken cycle warning cleanly without crashing recursion.
- Provide a **Spine** view (default on all screens, touch-friendly on Z Fold) and a **Table** view (wide screens `>= 1080px` page container only; hidden on narrow/Fold widths so zero horizontal scroll occurs).
- Support direct inline dating (Era + Year or relative constraint) without leaving the list, and drag-to-order rewriting only the affected adjacent `before` constraints.
- Provide the Era configuration affordance so writers can define or edit custom eras (`EraConfig`) directly from the Timeline.

## Ready for review

The lead refines the checkable list once `worldcrafter-o645` and `worldcrafter-1tm3` land. It must verify Era grouping, fractal expand/collapse, inline dating, drag-to-order constraint rewriting, wide-screen Table hidden on Fold (zero horizontal scroll), `cd app && bun run check`, `bun run build`, and `bun run shots <dir>` on 4K and Z Fold.

## Scope

In: `planning-timeline.tsx`, timeline CSS, EraConfig editor UI, fractal expand/collapse, inline dating, drag-to-order, and wide-screen Table view.
Out: Unified Event Editor (`worldcrafter-syza`), Etude filter (`worldcrafter-gdym`), Entity Dossier (`worldcrafter-31xw`).
