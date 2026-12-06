---
schema: atelier.item
schema_version: 3
id: worldcrafter-fhxl
title: Move Generate next (fire-first) + Prompt inline at the active block and collapse Layers behind a popover
status: open
mission: worldcrafter-ejbb
labels:
- ui
- editor
- layers
priority: high
blocked_by:
- worldcrafter-oo8z
- worldcrafter-of0g
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.749483098Z
---

## Goal

Declutter the document masthead and bring prose generation to the cursor: remove `Generate next`, legacy `Context · 0 cards`, and the 5-button layer toggle strip from the top-right masthead; render an out-of-flow inline action bar anchored to the active block in Plate (`position: absolute`, 0 px prose reflow) where `Generate next` (`⌘↵`) fires immediately and `Prompt` opens the editable Request slip; and collapse all apparatus layers behind a single labeled, keyboard-accessible `Layers ▾` popover.

Owed to the Outcome: writers generate and inspect prompts right beside their prose without masthead clutter, while preserving Paint-Only 0 px prose reflow. Detailed checklist to be refined by the mission lead once `worldcrafter-of0g` lands.

## Done when

- [ ] `Generate next`, `Context · 0 cards`, and the 5 always-visible layer toggles are removed from the masthead.
- [ ] An out-of-flow inline bar anchored to the active block/caret in Plate fires `Generate next` immediately (`⌘↵`, or opens Settings if no model is set) and provides a distinct `Prompt` button to inspect/edit the Request slip before sending.
- [ ] A single labeled, keyboard-accessible `Layers ▾` popover controls `Speakers`, `Time`, `Subtext`, `World`, and `Notes` (preserving scene-specific Subtext and active count), and `cd app && bun run measure:layers` confirms **0 px prose reflow**.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/src/app/shell.tsx`, `app/src/app/gloss.tsx`, `app/src/app/generation.ts`, `app/src/app/generation-ui.tsx`, `app/src/app/styles.css`, and tests. Out: mid-sentence insertion semantics (continues after active block as today).
