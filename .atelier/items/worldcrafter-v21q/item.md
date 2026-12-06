---
schema: atelier.item
schema_version: 3
id: worldcrafter-v21q
title: Build Wiki Article sheet with Plate prose, structured Infobox, and bidirectional Manuscript backlinks
status: open
mission: worldcrafter-ux8o
labels:
- ui
- wiki
priority: high
blocked_by:
- worldcrafter-htym
- worldcrafter-xwae
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.406785199Z
---

## Goal

Deliver the Wikipedia Article + Infobox experience for every World entity (characters, organizations, places, cultures, magic systems, technology, natural laws, species, objects, notes): freeform Plate prose body (creating/linking its `documentId` on demand) paired with a compact structured Infobox of its diegetic facets (`Drives`, `Memberships`, `Knowledge`, atomic `Fact`s, `Events`, `Counts`, with direct edits via `commands.ts`) and clickable **"In the Manuscript"** backlinks jumping directly to every scene (and paragraph/block when matched) where the entity or its facts appear. Wire reverse jumps from Manuscript entity/fact margin notes to the Wiki article.

Owed to the Outcome: writers author rich lore in prose without rigid forms while seeing and jumping directly between Wiki facts and Manuscript scenes. Detailed checklist to be refined by the mission lead once `worldcrafter-htym` and `worldcrafter-xwae` land.

## Done when

- [ ] Any World entity opens as a Wiki Article sheet with editable Plate prose (created on demand when `documentId` is absent), a compact Infobox showing its structured facets, and clickable **"In the Manuscript"** backlinks to scenes/blocks.
- [ ] Clicking an entity or atomic `Fact` reference in Manuscript apparatus navigates to its Wiki Article / record.
- [ ] `cd app && bun run check` passes.

## Scope

In: Wiki Article sheet, Infobox component, backlink navigation, and tests. Out: IDE split-pane shell and stacked sidebar (`worldcrafter-ejbb`), alias-based prose recognition (`worldcrafter-eh1z`).
