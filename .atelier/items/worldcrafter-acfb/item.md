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

- [ ] The writer selects a path, or part of one, and gets planned scenes in order, without an approval step. The result is kept and undone as in worldcrafter-gkw1. The agent may merge or split nodes and leaves out nodes that aren't story.
- [ ] The writer chooses which book or chapter they go in. Existing scenes keep their order.
- [ ] Adding scenes and placing them happens in one write, checked against the scene order and the book or chapter they go in, and safe to retry.
- [ ] Each scene has a title and synopsis, and links back to its nodes as decision 9 says. Node text is not copied into the manuscript as prose.
- [ ] If the manuscript changes while the agent works and a placement no longer makes sense, nothing is written and the writer is told why.
- [ ] Local Chromium trials of choosing a path, seeing the scenes and undoing them pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: planned scenes from one path. Out: several routes at once (backlog item worldcrafter-okm8), and drafting the scenes' prose.
