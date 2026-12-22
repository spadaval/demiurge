---
schema: atelier.item
schema_version: 3
id: worldcrafter-gkw1
title: Ask the agent to bring chosen parts of a story tree into the World
status: open
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by:
- worldcrafter-34g9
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
- [ ] The agent can read the tree: the selected nodes in full with their paths, and any other node on request. A saved proposal keeps what the agent read, so it can still be checked after the tree changes.
- [ ] The result is a saved proposal. Nothing changes until the writer accepts it, and declining leaves the world and tree as they were. After accepting, the tree's nodes are byte-for-byte what they were.
- [ ] The agent checks for existing articles by name and alias and proposes updates to them instead of duplicates.
- [ ] Where selected nodes contradict each other or the world, the agent says so in a note the writer sees in the review, before the changes.
- [ ] Each record created or updated links back to the nodes it came from, as decision 9 says, in the same write as the acceptance. The link survives reload and backup, and says so plainly if the node was later pruned or removed.
- [ ] Proposals can set an article's summary and aliases, which they can't today.
- [ ] Existing saved proposals still open and can be decided. Builds that don't know the new form show it as unsupported and leave it alone.
- [ ] A fixture test covers two nodes on different branches producing connected articles.
- [ ] Local Chromium trials of selecting nodes and reviewing the result pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: tree access for the agent and proposals for World records. Out: scenes, which are worldcrafter-acfb, and writing article prose, which is worldcrafter-h0zg. Until that lands, ideas arrive as article fields, summaries and notes.

Reuse the staging and review in `docs/rebuild/story-proposals.md`.
