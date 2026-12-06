---
schema: atelier.item
schema_version: 3
id: worldcrafter-oo8z
title: 'Amend DESIGN.md for IDE-for-Fiction layout: split panes, stacked sidebar, Talk backstage, inline Generate, collapsible Layers, and Settings'
status: building
mission: worldcrafter-ejbb
labels:
- design
- ui
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A411c46af-f76b-43f5-a7a7-a2527583970a%3Adelegate-task%3A842cba93-1975-4ca1-bba4-695bad6cdcbd
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.548891466Z
---

## Goal

Update `DESIGN.md` to establish the IDE-for-Fiction Night Edition contract settled in `.atelier/missions/worldcrafter-ejbb/shaping-demiurge-ux.md` and `.atelier/missions/worldcrafter-ejbb/design.md`, retiring the One Page Rule while preserving Night Edition's core craft rules (Two Voices, Vermilion Signature, One Job, Paint-Only 0 px reflow, Hairlines, no global unanchored chat).

## Done when

- [ ] `DESIGN.md` retires the One Page Rule and specifies generic IDE split panes (multiple tab groups side-by-side on desktop/widescreen, gloss column shown strictly by pane width to preserve 0 px prose reflow when toggling layers or opening slips, single-pane fallback at `≤860px`).
- [ ] `DESIGN.md` specifies the vertically stacked collapsible `Story` + `World` sidebar (replacing the 3-way `Manuscript / World / Topics` view switch), dedicated `Settings` page, Wikipedia-style per-page `Talk` backstage, collapsible `Layers ▾` popover, inline out-of-flow `Generate next` + `Prompt`, and zero-noise rules (no `"Nothing in the world inbox"`, no `"Context · 0 cards"`).
- [ ] `DESIGN.md` explicitly preserves Two Voices, Vermilion Signature, One Job, Paint-Only 0 px reflow, and scoped-only Talk pages (no global chat).
- [ ] `cd app && bun run check` passes.

## Scope

In: `DESIGN.md`. Out: app code changes (`worldcrafter-of0g` onward).
