---
schema: atelier.item
schema_version: 3
id: worldcrafter-gkw1
title: Ask the agent to bring chosen parts of a story tree into the World
status: dropped
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by:
- worldcrafter-34g9
- worldcrafter-cphx
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:31.300Z
---

## Goal

The writer says "I like this, this and this, add them to the world" and the agent does it. This is what makes a story tree better than keeping another app open.

## Done when

- [ ] The writer can select nodes anywhere in a tree, including on different branches, and tell the agent what to take from them.
- [ ] The agent can read the tree: the selected nodes in full with their paths, and any other node on request. What the agent read is kept with the request, so it can still be checked after the tree changes.
- [ ] The changes apply without an approval step, all together or not at all. A request that fails, is stopped, or meets records that changed meanwhile writes nothing and says so. The tree's nodes are byte-for-byte what they were.
- [ ] The writer sees what changed, with **Show** and **Undo**. One Undo reverses the whole request and keeps later work (worldcrafter-cphx). A record that stays because of later work keeps its link to the tree.
- [ ] The result stays with the tree: its summary, notes, **Show** and **Undo** are still there after the writer opens a created article and comes back, and after a reload. A read-only tab has Show and not Undo.
- [ ] Tree requests never appear in Saved reviews and never block Scratchpad Process, including interrupted ones and in builds from before this item.
- [ ] The agent checks for existing articles by name and alias and updates them instead of making duplicates. The app itself lists every existing field that was replaced or cleared, by comparing before and after. A test uses a simulated model that doesn't mention its overwrites.
- [ ] Where selected nodes contradict each other or the world, the agent says so in the summary, with what it chose.
- [ ] Each record created or updated links back to the nodes it came from, as decision 9 says, in the same write as the changes. The link survives reload and backup, and says so plainly if the node was later pruned or removed.
- [ ] The agent can set an article's summary and aliases this way.
- [ ] Existing saved proposals from Scratchpad Process still open and can be decided.
- [ ] A fixture test covers two nodes on different branches producing connected articles.
- [ ] Local Chromium trials of selecting nodes, seeing the result and undoing it pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: tree access for the agent, and applying its changes to World records. Out: scenes, which are worldcrafter-acfb, and writing article prose, which is worldcrafter-h0zg. Until that lands, ideas arrive as article fields, summaries and notes.

Share the planning and checks in `app/src/agent/proposal-plan.ts`. Don't stage through `createProposalService`, whose records belong to Saved reviews (decision 5).

## Report

Dropped: Dropped with the story-tree trial (worldcrafter-9tuz), which Sumeet agreed to close on 2026-12-24 because the idea moved into the manuscript (worldcrafter-ab2l, szwu). Bringing ideas into the World is not built anywhere else yet; file it afresh if it is wanted.
