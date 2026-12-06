---
schema: atelier.item
schema_version: 3
id: worldcrafter-of0g
title: Build generic IDE split-pane workspace shell and tab-group model
status: open
mission: worldcrafter-ejbb
labels:
- ui
- workspace
priority: high
blocked_by:
- worldcrafter-oo8z
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.598561331Z
---

## Goal

Walking skeleton for Mission `worldcrafter-ejbb`: replace the single-sheet tab model with a generic IDE split-pane workspace where any sheet (Scene, Wiki Article, Story Lens, Talk Page, Settings) can open side-by-side in independent tab groups, with per-pane tab strips, `Split Right` action, focus switching, reload persistence, gloss-column space reclamation when no layers/slip are open, and single-pane fallback at `≤860px`. See `architecture.md` in `.atelier/missions/worldcrafter-ejbb/`.

## Done when

- [ ] `app/src/workspace/tabs.ts` models pane groups (`panes` + `activePaneId`), migrates legacy single-group stored tab state cleanly, and persists across reloads.
- [ ] `app/src/app/shell.tsx` and `app/src/app/router.tsx` render split panes side-by-side on desktop/widescreen with independent tab strips, active-pane focus, `Split Right`, and clean pane close; opening the same document in two panes shares its single `DocumentSession` safely.
- [ ] Document/Article sheets show the gloss column strictly by pane width (wide panes reserve the gloss column so toggling layers/slips moves prose 0 px; narrow split panes and viewports `≤860px` use the single-column below-prose layout).
- [ ] Unit and app tests cover split, focus, close, reload persistence, and legacy tab migration; `cd app && bun run check` passes.

## Scope

In: `app/src/workspace/tabs.ts`, `app/src/app/tab-routes.ts`, `app/src/app/shell.tsx`, `app/src/app/router.tsx`, `app/src/app/styles.css`, and tests. Out: stacked sidebar (`worldcrafter-vv7s`), Talk backstage (`worldcrafter-rmce`), inline Generate & Layers (`worldcrafter-fhxl`).
