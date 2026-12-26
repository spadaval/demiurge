---
schema: atelier.item
schema_version: 3
id: worldcrafter-5eu0
title: Context menus for tabs and references, and moving a tab between panes
status: dropped
mission: null
labels:
- ui
- workspace
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: worldcrafter-of0g
created_at: 2026-12-06T18:01:37.486113658Z
---

## Goal

`DESIGN.md` (Sheets, "Moving tabs") says a tab drags to another pane's strip, or to a pane's right edge to make a new pane, and that its context menu offers "Move to the right pane" and "Move to the left pane" for the keyboard. `worldcrafter-of0g` built split panes with "Split right", focus, resizing and restore, but not moving a tab. Today the only way to get an open tab into another pane is to split and close the original.

Mission `worldcrafter-ejbb` does not need this to meet its Outcome, so it is filed on its own.

## Done when

- [ ] A tab can be dragged to another pane's tab strip, and to a pane's right edge to make a new pane, within the 420px pane minimum.
- [ ] A tab's context menu offers "Move to the right pane" and "Move to the left pane", reachable by keyboard.
- [ ] A reference's context menu offers "Open to the side", using the command `worldcrafter-rmce` built in `app/src/workspace/tabs.ts`. The app has no context menu yet, so this item builds the one menu both uses share; `⌘`/`Ctrl`-click already opens a reference beside.
- [ ] Moving the last tab out of a pane closes that pane; the layout is saved and restored on reload.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/src/workspace/tabs.ts`, `app/src/app/shell.tsx`, `app/src/app/styles.css`, and tests. Out: any change to what a pane can hold.

## Report

Dropped: Split panes were removed in 3b50159d (merged with worldcrafter-2gyr), so there is no other pane to move a tab to, and no Open to the side. DESIGN.md, Tabs: one page shows at a time. The rest exists: tabs move by dragging and with Alt+arrows, and tabs and references have context menus.
