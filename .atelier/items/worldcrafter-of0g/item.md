---
schema: atelier.item
schema_version: 3
id: worldcrafter-of0g
title: Build generic IDE split-pane workspace shell and tab-group model
status: building
mission: worldcrafter-ejbb
labels:
- ui
- workspace
priority: high
blocked_by:
- worldcrafter-oo8z
implementers:
- thread:delegated-task:command%3Amcp%3Aa526ae4c-06dd-45e7-8599-33b09399465f%3Adelegate-task%3A882b867c-1c72-4224-8ec8-9b4e5777f1f8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.598561331Z
---

## Goal

Walking skeleton for Mission `worldcrafter-ejbb`: replace the single-sheet tab model with a generic IDE split-pane workspace where any sheet (Scene, Wiki Article, Story Lens, Talk Page, Settings) can open side-by-side in independent tab groups, with per-pane tab strips, `Split Right` action, focus switching, reload persistence, a gloss column shown strictly by pane width, and single-pane fallback at `≤860px`. See `architecture.md` in `.atelier/missions/worldcrafter-ejbb/`.

## Done when

- [ ] `app/src/workspace/tabs.ts` models pane groups (`panes` + `activePaneId`), migrates legacy single-group stored tab state cleanly, and persists across reloads.
- [ ] `app/src/app/shell.tsx` and `app/src/app/router.tsx` render split panes side-by-side on desktop/widescreen with independent tab strips, active-pane focus, `Split Right`, and clean pane close; opening the same document in two panes shares its single `DocumentSession` safely.
- [ ] Document/Article sheets show the gloss column strictly by pane width (wide panes reserve the gloss column so toggling layers/slips moves prose 0 px; narrow split panes and viewports `≤860px` use the single-column below-prose layout).
- [ ] Dragging the divider between two panes resizes them, and the sizes are kept in the pane-group state and restored on reload (plan review `1-g2gh.2`; the mission's criterion promises resizing).
- [ ] `cd app && bun run build && bun run measure:layers` reports 0 px prose movement in the single-pane layout and in a two-pane split whose document pane is wide enough to reserve the gloss column; the harness is extended to measure the split (plan review `1-g2gh.3`).
- [ ] Unit and app tests cover split, focus, resize, close, reload persistence, and legacy tab migration; `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- `DESIGN.md` (amended by `worldcrafter-oo8z`) is the contract for pane widths, the 420px pane minimum, merging saved panes that no longer fit, and where "Open to the side" opens. Build to it.

## Scope

In: `app/src/workspace/tabs.ts`, `app/src/app/tab-routes.ts`, `app/src/app/shell.tsx`, `app/src/app/router.tsx`, `app/src/app/styles.css`, and tests. Out: stacked sidebar (`worldcrafter-vv7s`), Talk backstage (`worldcrafter-rmce`), inline Generate & Layers (`worldcrafter-fhxl`).
