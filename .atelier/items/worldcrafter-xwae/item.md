---
schema: atelier.item
schema_version: 3
id: worldcrafter-xwae
title: Migrate Manuscript rail, scene creation, and default layers onto the unified story store
status: building
mission: worldcrafter-ux8o
labels:
- architecture
- story
- layers
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A411c46af-f76b-43f5-a7a7-a2527583970a%3Adelegate-task%3Aef2ffcf5-e402-4040-ad51-bb619d3297ff
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.308964765Z
---

## Goal

Eliminate the `?demo`-vs-real-world seam so real worlds (without `?demo`) render books, chapters, scenes in reading order, chronology spark, and live bible-backed apparatus layers directly from `app/src/story/`, and creating a scene creates a bible-linked `Scene` + Plate document rather than an unlinked loose document.

## Done when

- [ ] `app/src/app/manuscript.ts` derives books, chapters, reading order, and chronology spark from `Story.scenes` (via `bible.state`) instead of legacy `loadOutline`, while gracefully showing unlinked loose documents separately.
- [ ] Creating a new scene from the workspace creates both a Plate `StoredDocument` and a linked `Scene` record in `Story.scenes` (rolling back cleanly if either write fails), immediately appearing in reading order in a fresh real world.
- [ ] `app/src/app/main.tsx` wires real worlds to live bible-backed layers (`app/src/layers/bible.ts`) rather than an empty `layerSource`.
- [ ] `app/src/layers/state.ts` (and `shell.tsx` / `gloss.tsx`) does not default `Speakers` on for scenes that have zero speaker annotations, while preserving Paint-Only 0 px prose reflow (`bun run measure:layers`).
- [ ] `app/scripts/measure-layers.ts` picks a free debugging port and a per-run Chrome profile directory instead of the fixed port `9333` and `/tmp/demiurge-measure`, so two checkouts can measure at the same time.
- [ ] Unit and app tests cover real-world (non-demo) scene creation, reading order, and layer defaults; `cd app && bun run check` passes.

## Scope

In: `app/src/app/manuscript.ts`, `app/src/app/main.tsx`, `app/src/layers/state.ts`, scene creation command, and tests. Out: IDE stacked sidebar & split-pane redesign (`worldcrafter-ejbb`) and `?demo` seed rewrite (`worldcrafter-q2z9`).
