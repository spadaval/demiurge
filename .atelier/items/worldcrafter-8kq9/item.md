---
schema: atelier.item
schema_version: 3
id: worldcrafter-8kq9
title: Rebuild World Timeline as Era-grouped fractal spine and wide-screen Table
status: building
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-o645
- worldcrafter-1tm3
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-8kq9-r1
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

- [ ] `planning-timeline.tsx` groups events strictly by Era (from `EraConfig` via `app/src/story/eras.ts`, plus `"Unplaced"` for undated events), displaying era coordinates in tabular monospace (`.tabular` / `--time`) using Obsidian & Bone tokens (`worldcrafter-o645`).
- [ ] Events with nested children (`parentEventId` via `resolveEventHierarchy` in `app/src/time/hierarchy.ts`) show a quiet disclosure toggle with nested count (`3 nested`) and expand/collapse children inline along a `1px` `--rule-strong` vertical rail; any sync-broken `event_cycle` warning surfaces cleanly without crashing recursion.
- [ ] Provides a **Spine** view (default on all screens, touch-friendly on Z Fold) and a **Table** view (wide screens `>= 1080px` page container only; hidden below `1080px` / Z Fold so zero horizontal scroll occurs).
- [ ] Supports inline dating (Era + Year or relative constraint) directly in the list, drag-to-order rewriting only the affected adjacent `before` constraints, and an Era configuration editor UI (`setEraConfig`) directly from the Timeline.
- [ ] `cd app && bun run check`, `bun run build`, `bun run shots /tmp/shots-8kq9` (on 4K and Z Fold with visual screenshot inspection confirming zero overflow and clean alignment), and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: `planning-timeline.tsx`, timeline CSS, EraConfig editor UI, fractal expand/collapse, inline dating, drag-to-order, and wide-screen Table view.
Out: Unified Event Editor (`worldcrafter-syza`), Etude filter (`worldcrafter-gdym`), Entity Dossier (`worldcrafter-31xw`).
