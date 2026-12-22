---
schema: atelier.item
schema_version: 3
id: worldcrafter-acfb
title: Turn a path through a story tree into planned scenes
status: open
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by:
- worldcrafter-gkw1
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:31.865Z
---

## Goal

When a path through a tree is already a story, the writer can turn it into planned scenes in the manuscript and start writing from there.

## Done when

- [ ] The writer selects a path, or part of one, and gets a saved proposal of planned scenes in order. The agent may merge or split nodes and leaves out nodes that aren't story.
- [ ] The writer chooses which book or chapter they go in. Existing scenes keep their order.
- [ ] Saved proposals support adding a scene and placing it in one step, checked against the scene order and the book or chapter it goes in, with the same stale-write, retry and atomic acceptance guarantees as other records.
- [ ] Each scene has a title and synopsis, and links back to its nodes as decision 9 says. Node text is not copied into the manuscript as prose.
- [ ] If the manuscript changed after the proposal was made, a placement that no longer makes sense is refused with an explanation.
- [ ] Local Chromium trials of choosing a path and reviewing the scenes pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: planned scenes from one path. Out: several routes at once (backlog item worldcrafter-okm8), and drafting the scenes' prose.
