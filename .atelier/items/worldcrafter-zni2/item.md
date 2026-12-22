---
schema: atelier.item
schema_version: 3
id: worldcrafter-zni2
title: Store story trees with the world, in backups, history and sync
status: open
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:27.904Z
---

## Goal

Story trees have a safe home before there is a page for them. A world holds any number of trees, each a set of nodes with one parent, a direction, the resulting text and a permanent ID (decisions 1 and 2 of the mission).

This comes first because a new kind of record touches backups, Git history, sync and older builds, and getting that wrong loses writing.

## Done when

- [ ] Commands create, rename and remove a tree; add a node; edit its direction or text; prune a branch and restore it. Each refuses a missing parent, a cycle or a stale edit without writing anything.
- [ ] Nodes are stored so that two devices adding to different branches of one tree both keep their work after a simulated sync.
- [ ] On memory and IndexedDB, trees round-trip through a JSON backup, a version switch and a Git bundle, including pruned nodes.
- [ ] A world with trees exports under a new world file version that older builds refuse. A world without trees exports exactly as before.
- [ ] An existing database upgrades with every record intact.
- [ ] Trees never appear in the story bible, Drafts, manuscript, counts or any existing model request.
- [ ] `docs/rebuild/` describes the record, and `cd app && bun run check` passes.

## Scope

In: storage, sync protocol, world file, history and a typed module that owns the record's shape. Out: any interface or model call.

Start from `COLLECTION_NAMES` in `app/src/storage/types.ts`. Adding a collection makes the type checker list most places that need it, but not all: see worldcrafter-a8v5.
