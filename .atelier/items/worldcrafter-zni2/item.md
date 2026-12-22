---
schema: atelier.item
schema_version: 3
id: worldcrafter-zni2
title: Store story trees with the world, in backups, history and sync
status: in_review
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

- [x] Commands create, rename, remove and restore a tree, including one with no nodes; add a node, including several first nodes; edit its direction or text; prune a branch and restore it. Each refuses a missing parent, a cycle or a stale edit without writing anything.
- [x] Nodes are stored so that two devices adding to different branches of one tree both keep their work after a simulated sync.
- [x] Simulated sync that adds a node to a removed tree, delivers a node without its parent, forms a cycle or edits one node on two devices loses no text. Each case loads and is reported, as decision 8 says.
- [x] On memory and IndexedDB, trees round-trip through a JSON backup, a version switch and a Git bundle, including pruned nodes.
- [x] A world with trees exports as version 7, which older builds refuse. A world without trees exports the same bytes as before under versions 3 to 6, without the new collection's key. Existing version 1 to 6 files still import. Git checkpoints follow the same rule.
- [x] Records of an unknown kind or version in the collection survive load, save, export and sync unchanged.
- [x] An existing database upgrades with every record intact.
- [x] Two copies of one world, one with trees added, give byte-for-byte the same manuscript order, word counts, download, Drafts, continuity findings and assembled writing and Talk requests.
- [x] `docs/rebuild/` describes the record, and `cd app && bun run check` passes.

## Scope

In: storage, sync protocol, world file, history and a typed module that owns the record's shape. Out: any interface or model call.

Start from `COLLECTION_NAMES` in `app/src/storage/types.ts`. Adding a collection makes the type checker list some places that need it, but not all: see worldcrafter-a8v5. Fix that one first if it is the simpler route. Follow decision 8 of the mission.

## Report

A world can now hold story trees in their own `treeRecords` collection, and nothing the writer puts in one is lost by backup, versions or sync. There is no page for them yet. `docs/rebuild/story-trees.md` describes the records, commands and sync cases.

How each part was checked:

- **Commands, unknown records:** `app/src/trees/store.test.ts`, over memory and IndexedDB. Each refusal compares the whole store before and after.
- **Sync:** `app/src/trees/sync.test.ts` runs two devices through the real Worker handler and ledger, in-process.
- **JSON, version switch, Git bundle:** `app/src/trees/round-trip.test.ts`. Versions only exist over IndexedDB, so the memory case checkpoints from memory and restores each version into a new memory store.
- **Older builds:** besides the tests, I ran master at 95974ec62f8a against this branch. For versions 3 to 6, on both adapters, the JSON and the Git tree hash were identical. The old build refused the version 7 file and the version 7 checkpoint. That script was a one-off and is not committed. The Git hash is pinned in the round-trip test.
- **Database upgrade:** a version 9 database with a record in every store, in `app/src/storage/indexeddb.test.ts`.
- **Trees stay out of canon:** `app/src/trees/isolation.app.test.tsx` runs the real app services over two copies of a world.

Choices to review:

- Removing a tree and pruning a branch are separate marker records, so neither competes with an edit made on another device. A marker lists the nodes it hid, which is how a node added later elsewhere is found and reported.
- When two devices edit one record, the first to sync wins and sync saves the other edit as a copy record in the same write.
- A node can still be edited while its branch is pruned or its tree is removed. Refusing would lose text that arrives after the writer hides the node.

For later items:

- **worldcrafter-6ntl or worldcrafter-l8bu:** no command dismisses a copy once the writer has dealt with it. The page that shows copies needs one.
- **worldcrafter-a8v5 looks done:** dump and restore are now driven or type-checked from `COLLECTION_NAMES`. I left the item open for the lead to close.
- **Deploying sync:** a Worker from before this change refuses any push that holds a tree record, so deploy the Worker before the app. Nothing is deployed today.
