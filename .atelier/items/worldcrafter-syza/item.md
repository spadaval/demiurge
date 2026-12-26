---
schema: atelier.item
schema_version: 3
id: worldcrafter-syza
title: Build unified docked/page Event Editor with What changes here and fix backstory gap rule
status: building
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-o645
- worldcrafter-1tm3
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-syza-r1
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

- [ ] A single shared Event Editor component renders docked in `.side-panel` beside the World Timeline on wide screens (`>= 1080px` page container) and as a full page on Z Fold (`< 1080px`) or direct Event route navigation.
- [ ] Supports inline editing of Title, Summary, When (Era + Year via `parseEraWhen`/`writeEraWhen`, precision, or relative constraint), Parent Event (`parentEventId` picker rejecting invalid/cyclic parents), Participants, Causality (causes/effects), Accounts (`Version`), and Linked Scenes.
- [ ] Replaces `"Touched by"` with a computed **`"What changes here"`** section listing every transition anchored to the event (existing Membership, Knowledge, and Drive turns; cleanly structured for Schema v2 expansion in `worldcrafter-gdym`).
- [ ] Gap detection no longer flags backstory events without linked scenes as `event_unreferenced` gaps (covered by unit tests).
- [ ] `cd app && bun run check`, `bun run build`, `bun run shots /tmp/shots-syza` (on 4K and Z Fold with visual inspection), and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: Unified Event Editor component, `.side-panel` docking from Timeline on wide screens, full-page Event route, `"What changes here"` over existing anchors, deleting `"Touched by"` copy, and fixing backstory `event_unreferenced` gap rules.
Out: World Timeline list/table rebuild (`worldcrafter-8kq9`), Schema v2 verb-first predicates and Etude linking (`worldcrafter-gdym`).
