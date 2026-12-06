---
schema: atelier.item
schema_version: 3
id: worldcrafter-mxoa
title: A draft left by a removed or unlinked scene keeps the scene's name
status: open
mission: null
labels:
- storage
- story
priority: low
blocked_by:
- worldcrafter-htym
- worldcrafter-xwae
implementers: []
ready: null
trivial: null
caused_by: worldcrafter-xwae
created_at: 2026-12-06T17:57:30.354935379Z
---

## Goal

A linked scene's name is stored once, in `Scene.title` (`.atelier/missions/worldcrafter-ux8o/architecture.md` §5), and its document's stored `title` is not kept in step. So when a scene is removed, unlinked or relinked, the prose document it leaves appears under Drafts with whatever title it last stored, usually `Untitled`, and the writer cannot tell which draft it is without opening it. The prose itself is intact.

`worldcrafter-xwae` first copied the name onto the document by writing the whole document in the story batch. Review finding `4-ya3w.2` showed that this overwrites prose saved between the load and the batch, so the lead took the copy out of that item. This item brings the name back without that risk.

## Done when

- [ ] Removing, unlinking or relinking a scene leaves its former document as a loose draft whose title is the scene's name.
- [ ] The write that sets the title cannot replace the document's content: a test holds the removal's storage batch, saves and closes the prose, releases the batch, and finds both the saved text and the scene's name.
- [ ] The same holds for a Wiki article's document when its entity is removed, if `worldcrafter-v21q` has landed.
- [ ] `cd app && bun run check` passes.

## Scope

In: one way to set a stored document's title without writing its content, such as a title-only operation in a storage batch (both `StorageAdapter`s, their contract tests, and the sync change it records), or a rename through the document's own writer. Out: syncing a linked document's title while the link exists, which §5 rules out.
