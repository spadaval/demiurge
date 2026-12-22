---
schema: atelier.item
schema_version: 3
id: worldcrafter-zni2
title: Store story trees with the world, in backups, history and sync
status: building
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa1a76559-6693-4b4e-83e2-8619aac6bf80%3Adelegate-task%3Ad79e3532-23c8-4a43-a43a-bda432066b1f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:27.904Z
---

## Goal

Story trees have a safe home before there is a page for them. A world holds any number of trees, each a set of nodes with one parent, a direction, the resulting text and a permanent ID (decisions 1 and 2 of the mission).

This comes first because a new kind of record touches backups, Git history, sync and older builds, and getting that wrong loses writing.

## Done when

- [ ] Commands create, rename, remove and restore a tree, including one with no nodes; add a node, including several first nodes; edit its direction or text; prune a branch and restore it. Each refuses a missing parent, a cycle or a stale edit without writing anything.
- [ ] Nodes are stored so that two devices adding to different branches of one tree both keep their work after a simulated sync.
- [ ] Simulated sync that adds a node to a removed tree, delivers a node without its parent, forms a cycle or edits one node on two devices loses no text. Each case loads and is reported, as decision 8 says.
- [ ] On memory and IndexedDB, trees round-trip through a JSON backup, a version switch and a Git bundle, including pruned nodes.
- [ ] A world with trees exports as version 7, which older builds refuse. A world without trees exports the same bytes as before under versions 3 to 6, without the new collection's key. Existing version 1 to 6 files still import. Git checkpoints follow the same rule.
- [ ] Records of an unknown kind or version in the collection survive load, save, export and sync unchanged.
- [ ] An existing database upgrades with every record intact.
- [ ] Two copies of one world, one with trees added, give byte-for-byte the same manuscript order, word counts, download, Drafts, continuity findings and assembled writing and Talk requests.
- [ ] `docs/rebuild/` describes the record, and `cd app && bun run check` passes.

## Scope

In: storage, sync protocol, world file, history and a typed module that owns the record's shape. Out: any interface or model call.

Start from `COLLECTION_NAMES` in `app/src/storage/types.ts`. Adding a collection makes the type checker list some places that need it, but not all: see worldcrafter-a8v5. Fix that one first if it is the simpler route. Follow decision 8 of the mission.
