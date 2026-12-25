---
schema: atelier.item
schema_version: 3
id: worldcrafter-syza
title: Build unified docked/page Event Editor with What changes here and fix backstory gap rule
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
created_at: 2026-12-25T22:54:38.670Z
---

## Goal

Replace the read-only Event dump (`app/src/app/record-page.tsx`) with a single unified **Event Editor** that docks in `.side-panel` beside the World Timeline on wide screens and opens as a full page on Z Fold and deep links—eliminating `"Touched by"` jargon and false `event_unreferenced` gap nags on backstory events.

See mission [design.md](../../missions/worldcrafter-4jvf/design.md) §2 for layout and interaction rules.

Owes mission criteria 4 and 8:
- Build one shared Event Editor component rendered in `.side-panel` on wide screens (`>= 1080px` page container) beside the Timeline, and as a full page on Z Fold or direct route navigation.
- Support inline editing of Title, Summary, When (Era + Year, precision, or relative constraint), Parent Event (`parentEventId` picker preventing cycles), Participants, Causality (causes/effects), Accounts (`Version`), and Linked Scenes.
- Replace `"Touched by"` with a computed **`"What changes here"`** section listing every transition anchored to the event (existing Membership, Knowledge, and Drive turns; extensible for Schema v2 in `worldcrafter-gdym`).
- Update gap detection so backstory events without linked scenes are no longer flagged as `event_unreferenced` gaps.

## Ready for review

The lead refines the checkable list once `worldcrafter-o645` and `worldcrafter-1tm3` land. It must verify inline editing of all event fields, docked `.side-panel` on 4K vs full page on Fold, `"What changes here"` rendering, removal of `"Touched by"` and backstory `event_unreferenced` nags, `cd app && bun run check`, `bun run build`, and `bun run shots <dir>`.

## Scope

In: Unified Event Editor component, `.side-panel` docking from Timeline on wide screens, full-page Event route, `"What changes here"` over existing anchors, deleting `"Touched by"` copy, and fixing backstory `event_unreferenced` gap rules.
Out: World Timeline list/table rebuild (`worldcrafter-8kq9`), Schema v2 verb-first predicates and Etude linking (`worldcrafter-gdym`).
