---
schema: atelier.item
schema_version: 3
id: worldcrafter-fhxl
title: Move Generate next (fire-first) + Prompt inline at the active block and collapse Layers behind a popover
status: building
mission: worldcrafter-ejbb
labels:
- ui
- editor
- layers
priority: high
blocked_by:
- worldcrafter-oo8z
- worldcrafter-of0g
- worldcrafter-xwae
implementers:
- thread:delegated-task:command%3Amcp%3Afa150a10-8903-4824-8651-709b9a05ab6b%3Adelegate-task%3Ac762a3aa-eae9-4b92-97b3-9114736633e4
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
- [ ] A single labeled, keyboard-accessible `Layers ▾` popover controls `Speakers`, `Time`, `Subtext`, `World`, and `Notes` (preserving scene-specific Subtext and active count), and `app/scripts/measure-layers.ts` is updated to drive `Layers ▾` and confirm **0 px prose reflow** across layer toggles, inline `Generate next`/`Prompt` bar appearance/movement, and Request slip opening.
- [ ] `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- `DESIGN.md` (amended by `worldcrafter-oo8z`) makes the Speakers dot on the Layers button and the Speakers toggle underline neutral (`ink-2`), not the first speaker's colour (`say-0`), which the shipped app still uses. Change it here.
- `app/scripts/measure-layers.ts` now measures one pane and a two-pane split (`worldcrafter-of0g`), on a free port (`worldcrafter-xwae`). Keep both measurements when you change it to drive `Layers ▾`.

## Scope

In: `app/src/app/shell.tsx`, `app/src/app/gloss.tsx`, `app/src/app/generation.ts`, `app/src/app/generation-ui.tsx`, `app/src/app/styles.css`, and tests. Out: mid-sentence insertion semantics (continues after active block as today).
