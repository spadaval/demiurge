---
schema: atelier.item
schema_version: 3
id: worldcrafter-3oqu
title: Open a Wiki folder as a collection without losing tree controls
status: building
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by:
- worldcrafter-5cci
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Abcfc73b9-be04-4636-a2a1-83d7eaee27ac
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:49:31.772Z
---

## Goal

Open a Wiki folder to read its description, browse its children and set the defaults for the next article.

## Done when

- [ ] Give each folder a stable sheet and a title link separate from disclosure, drag and actions. Verify saved panes, old article links, empty folders, repeated names, nested moves, Back, renames, deletion and missing IDs. Link folders from World home.
- [ ] Show direct child folders and active article summaries in tree order, including a useful empty state. Child links open the right page. Do not expose hidden entries or substitute notes for summaries.
- [ ] Edit name, description and optional default kind. Test inherited suggestions, clearing a default, invalid moves, failed saves, readonly state, reload and changing tabs during an edit. Preserve Move, reveal and existing folder actions.
- [ ] Create a child folder on its page with the correct parent and title focus. Replace the sidebar folder creation form. Keep article creation available with the folder selected pending worldcrafter-z98y.
- [ ] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Own folder pages and Wiki disclosure. Keep existing folder deletion semantics. Article creation and its contextual shortcuts finish in worldcrafter-z98y.
