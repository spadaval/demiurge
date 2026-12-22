---
schema: atelier.item
schema_version: 3
id: worldcrafter-l8bu
title: See the whole story tree, and prune or regenerate a branch from it
status: building
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by:
- worldcrafter-6ntl
implementers:
- thread:delegated-task:command%3Amcp%3Ab20f664c-3162-4ad8-ac2b-48522146e78a%3Adelegate-task%3A47460c69-7646-4c80-88e7-dc7e3bf135b2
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

Added by the lead on 2026-12-22, after worldcrafter-6ntl landed:

- **No real model calls.** Tests and trials use simulated providers. Do not call a hosted or local model, through the app, a CLI or a script: the mission's Authority leaves that spending to Sumeet.
- **Pruned nodes with a kept copy.** If a node was edited on two devices and its branch is then pruned, the second text is hidden until the branch is restored. Say so where the pruned branch is listed, so the writer knows there is a choice waiting inside it.
- **Empty nodes.** A direction resent after a dropped connection can leave an empty node beside the new one. Prune must work on it like any other node.
- **Small fixes to take along,** from worldcrafter-6ntl's review (`.atelier/items/worldcrafter-6ntl/reviews/1-j8ao.md`, findings 1 to 3):
  - Removing a second tree after the writer folded "Removed story trees" leaves the fold closed and focuses a hidden button (`story-tree-sidebar.tsx`).
  - `SentRequest` reloads the stored request on every streamed token when its panel is open during Try again (`story-tree-page.tsx`).
  - Try again on an empty ancestor node doesn't get Escape, the live status or scroll-into-view, and can stream behind an open manual edit of the same node (`story-tree-page.tsx`, `story-trees.ts`).
- **Trial notes.** Add the instructions for Sumeet to the mission's existing `notes.md` under a heading of their own. Include how to build and open the app, how to set up a model, and that edited instructions stay in the browser and don't travel with backups or sync, so Sumeet can say whether they should.
