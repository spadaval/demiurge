---
schema: atelier.item
schema_version: 3
id: worldcrafter-l8bu
title: See the whole story tree, and prune or regenerate a branch from it
status: open
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by:
- worldcrafter-6ntl
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:29.044Z
---

## Goal

The writer can see everywhere an idea has gone and act on it from there. A list of branches in a sidebar doesn't do this, which is one of the reasons for the mission.

After this item, Sumeet tries the page on real ideas before anything else is built.

## Done when

- [ ] The whole tree shows as a layout the app arranges, with zoom, pan and folding. Each node shows a short label, and the current path stands out.
- [ ] Opening a node in the tree shows its path for reading and writing. The two views always agree on the current node.
- [ ] Prune hides a node and everything below it, says how many nodes that is, and can be undone at once or later, including after reload.
- [ ] Regenerate adds a new result beside the old one with the same direction. The writer can change the direction first. The old result and everything below it stay.
- [ ] Labels need no model call. A writer can rename one.
- [ ] Every action works by keyboard and touch, and the tree has a text equivalent for screen readers.
- [ ] A 300-node tree opens, pans and folds without visible delay in local Chromium. Record the measured times.
- [ ] Trials at 320, 860 and 1,400 pixels pass. `DESIGN.md` describes the view, and `cd app && bun run check` passes.
- [ ] The mission's `notes.md` tells Sumeet how to try it, and what to compare with Vibe Tavern and LM Studio.

## Scope

In: the tree view, prune, restore and regenerate. Out: dragging nodes to new positions or parents, and rejoining branches.

Added by the lead on 2026-12-22:

- **The tree is a main view, not a sidebar list.** Sumeet described it as a canvas or whiteboard. On a wide pane it takes real room beside the path, and on a narrow pane it is a full view of its own (decision 4).
- **Keep the layout easy to change.** Sumeet hasn't seen this arrangement yet. Keep the layout algorithm, the view and the page's arrangement separate, so the trial can change one without the others.
