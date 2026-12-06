---
schema: atelier.item
schema_version: 3
id: worldcrafter-z2a8
title: Layers popover says "none in this scene" on a layer the scene has no data for
status: open
mission: null
labels:
- ui
- layers
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: worldcrafter-fhxl
created_at: 2026-12-06T18:38:21.098910700Z
---

## Goal

`DESIGN.md` (the Layers control, "Rows") says a layer the sheet has no data for shows its row dimmed with "none in this scene" at the right, and can still be pressed. `worldcrafter-fhxl` built the `Layers ▾` popover without the hint: the Layers button sees the scene's own annotations but not the story-bible and Talk layers a scene also gets, so on a scene from the story bible the hint would have been wrong. The lead accepted that and filed this.

## Done when

- [ ] The popover knows, per layer, whether the open sheet has any note or mark for it from every source that paints it: the scene's annotations, the story bible's notes, and Talk's passage topics.
- [ ] A layer with none shows "none in this scene" as `DESIGN.md` specifies, and still toggles; a layer with data from any source shows no hint.
- [ ] Opening the popover and the hint appearing move the prose 0 px (`cd app && bun run build && bun run measure:layers`), and `cd app && bun run check` passes.

## Scope

In: the Layers popover in `app/src/app/shell.tsx` or `app/src/app/gloss.tsx`, the layer sources it reads, and tests. Out: changing a layer's default, which `worldcrafter-xwae` settled.
