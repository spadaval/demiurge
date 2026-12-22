---
schema: atelier.item
schema_version: 3
id: worldcrafter-l8bu
title: See the whole story tree, and prune or regenerate a branch from it
status: approved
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

- [x] The whole tree shows as a layout the app arranges, with zoom, pan and folding. Each node shows a short label, and the current path stands out.
- [x] Opening a node in the tree shows its path for reading and writing. The two views always agree on the current node.
- [x] Prune hides a node and everything below it, says how many nodes that is, and can be undone at once or later, including after reload.
- [x] Regenerate adds a new result beside the old one with the same direction. The writer can change the direction first. The old result and everything below it stay.
- [x] Labels need no model call. A writer can rename one.
- [x] Every action works by keyboard and touch, and the tree has a text equivalent for screen readers.
- [x] A 300-node tree opens, pans and folds without visible delay in local Chromium. Record the measured times.
- [x] Trials at 320, 860 and 1,400 pixels pass. `DESIGN.md` describes the view, and `cd app && bun run check` passes.
- [x] The mission's `notes.md` tells Sumeet how to try it, and what to compare with Vibe Tavern and LM Studio.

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

## Report

A writer can now see a whole story tree drawn beside the path they are reading, and act on any part of it. In a pane under 960px the text and the tree are two views with a switch.

How each part was checked:

- **In Chrome:** `bun run check:story-trees`, new and committed, drives the built app at 320, 860 and 1,400px with a mouse, simulated touch and the keyboard, against a stub model. It passes. It checks panning, pinch and wheel zoom, folding, both views staying on one node, prune with undo and after a reload, rename, regenerate, 44px touch targets and that nothing scrolls sideways.
- **300 nodes, 39 deep, at 1,400px,** median and worst in ms from the action to the drawn frame: open 71 and 101, pan 17 and 17 per frame, zoom 16 and 40, fold 8 and 18, unfold 40 and 42, go to another node 17 and 18. A frame is 17. An earlier run is in `docs/rebuild/story-trees.md`.
- **The page:** `story-trees.app.test.tsx` covers the same actions against the stored records, the request a regenerate sends, focus after each action, folds after a reload, and what prune refuses.
- **Records:** store, sync, backup, Versions and Git bundle tests cover labels. `layout.test.ts` checks that no boxes overlap in 40 random trees.
- **The full check:** `bun run check` passes, with 4,575 tests.

No real model was called. Physical phones, Safari and a real screen reader were not tried.

Choices to review:

- **Labels are their own record,** `<tree>/label/<node>`, so naming a node never competes with an edit to it elsewhere. If two devices name one node, the page offers both names.
- **The tree grows downward,** in the direction the path reads. A very bushy tree gets wide, and showing all of it can leave only its shape.
- **Arrow keys follow the picture:** Down goes in and Right moves along the row. The ARIA tree is marked horizontal to match.
- **Prune asks nothing first,** because it can be undone at any time. It stops anything being written in the branch, and refuses while an edit in it isn't saved.
- **Regenerate always opens the direction first,** so it takes two presses. That keeps a stray press from spending on a model.
- **The page's notices moved** from above the text box to a row under both views, so Undo is in sight from either.
- **The text column is narrower beside the tree:** about 480px at a 1,400px window, where it was 620px.

The three small fixes from worldcrafter-6ntl's review are in, each with a test.

Also changed:

- `scripts/chrome.ts` holds the Chrome helpers that `first-prose.ts` had, so both checks share them. `check:first-prose` was already failing on the base, because New article no longer opens a form. Its steps are updated and it passes.
- Comparing Versions names a label by what it says.

Found and not fixed: `find-dialog.app.test.tsx` fails three tests when it runs straight after `anchored-talk.app.test.tsx` alone. The base does the same, and the standard run passes. Filed as worldcrafter-y9tn.

### Responses

- 1-vy7i.1: fixed in 95bd5dd28cdebd5b300e7980550af651744ae3a7
- 1-vy7i.2: fixed in 7d7883e5d6b58d0c26f599e2a129e82c20693d06
