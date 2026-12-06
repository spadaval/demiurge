---
schema: atelier.mission
schema_version: 3
id: worldcrafter-ux8o
title: Unified World Wiki, Diegetic/Narrative Split, and Bible Migration
status: open
labels:
- architecture
- wiki
- story-model
lead: null
planners:
- b09f3b90-2ab7-4616-b602-fea7c1ca6604
created_at: 2026-12-06T06:46:31.795633009Z
---

## Why

Started from Sumeet's direction on 2026-12-06 after testing the deployed app and completing two shaping passes (`docs/shaping/demiurge-ux.md` and `docs/shaping/world-ontology.md`).

Two structural seams currently undermine Demiurge's usability in real (non-demo) worlds:
1. **Two disconnected World models:** The November typed story bible (`app/src/story/`) handles plot and continuity mechanics (`Actor`, `Drive`, `Event`, `Fact`, `Count`, `Knowledge`, `Scene`, `OpenQuestion`, `Contradiction`), but has no rich prose articles or non-actor world kinds (`place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`). Meanwhile, the October `app/src/world/` (`worldEntries`) system still sits in storage with no UI to create entries and no folder hierarchy.
2. **Real worlds vs. `?demo` seam:** `app/src/app/manuscript.ts` still reads the legacy `outline` (only populated by `app/src/demo/ninefold.ts`), `app/src/app/main.tsx` gives real worlds an empty `layerSource`, and `New document` creates a loose document instead of a bible-linked scene — so real worlds lack reading order, chronology spark, and live layers.

Sumeet's settled direction (`docs/shaping/world-ontology.md`) separates **World (diegetic truth — Wiki articles in arbitrary folders with starter folders + structured Infobox facets)** from **Story (narrative telling — Manuscript scenes + pacing/reveals/questions/contradictions)**, with **one canonical entity ID** across both sides and bidirectional World ↔ Manuscript links.

## Outcome

One canonical World + Story data model persisted through `StorageAdapter` (memory and IndexedDB) with lossless JSON export/import and sync tombstones:
- Worldbuilding lives in a real **Wiki** with arbitrary nested folders (pre-seeded with starter folders on world creation), freeform Plate prose articles, structured Infobox facets (`Drives`, `Memberships`, `Knowledge`, atomic `Fact`s, `Events`, `Counts`), and bidirectional **"In the Manuscript"** backlinks.
- Real worlds drive the Manuscript rail, scene creation, and apparatus layers directly from the unified story store (retiring the `?demo`-only `outline` and empty `layerSource` seam).
- Both human and Story Agent operate on the same typed Wiki/folder/entity commands and queries.

## Success criteria

- **Unified storage & round-trip (`worldcrafter-htym`):** `cd app && bun run check` passes with storage contract tests (memory + IndexedDB) and lossless `world-file.ts` JSON export/import covering World folders, starter-folder seeding on new worlds, non-actor entity refs, optional `documentId` linkage, and sync tombstones. Existing v1/v2 world files and IndexedDB databases still load without data loss.
- **Real-world manuscript & layers (`worldcrafter-xwae`):** Creating a scene in a fresh (non-demo) world creates a bible-linked `Scene` + Plate document, appears in reading order with chronology spark when placed in time, drives live bible apparatus layers, and does not default `Speakers` on when no speaker source exists. `cd app && bun run check` passes.
- **Agent tool parity (`worldcrafter-9tvf`):** Story Agent tools expose folder, Wiki article, non-actor entity, and backlink commands/queries with validation and headless runner tests passing.
- **Wiki Article + Infobox + Backlinks (`worldcrafter-v21q`):** Opening any World entity renders its Plate prose article (creating/linking `documentId` on demand), a compact structured Infobox of its diegetic facets (with direct edits via `commands.ts`), and clickable **"In the Manuscript"** backlinks jumping to scenes/paragraphs where the entity or its atomic `Fact`s appear; Manuscript notes/references jump back to the Wiki article.
- **Demo & docs aligned (`worldcrafter-q2z9`):** `?demo` seeds starter folders, Wiki articles, and unified scenes without calling legacy `runOutlineCommand`, and `PRODUCT.md` + `docs/rebuild/story-model.md` document the Diegetic (World) vs. Narrative (Story) split.
- **Not proven by this mission:** The full IDE split-pane shell, vertically stacked Story/World sidebar redesign, Wikipedia-style `Talk` backstage header UI, inline `Generate next`, and collapsible `Layers ▾` belong to Mission `worldcrafter-ejbb`. Alias-based prose mention scanning across unlinked paragraphs remains `worldcrafter-eh1z`.

## Scope

**Enablers:**
- `worldcrafter-htym` (Walking Skeleton): Unify World Wiki entities, arbitrary nested folders, and starter folders in `StorageAdapter` and `app/src/story/`.
- `worldcrafter-xwae`: Migrate Manuscript rail, scene creation, and default layers off legacy `outline` / empty `layerSource` onto the unified story store.

**Delivery:**
- `worldcrafter-9tvf`: Expose World Wiki folder, article, and backlink commands/queries as typed Story Agent tools.
- `worldcrafter-v21q`: Build Wiki Article sheet with Plate prose, structured Infobox, and bidirectional Manuscript backlinks.
- `worldcrafter-q2z9`: Migrate `?demo` seed and docs (`PRODUCT.md`, `docs/rebuild/story-model.md`) to the unified World/Story model.

**Out of scope:**
- Generic IDE split-pane shell, vertically stacked Story+World sidebar, Settings page, Talk backstage header, inline `Generate next`, and collapsible `Layers ▾` (Mission `worldcrafter-ejbb`).
- Alias-based prose entity recognition (`worldcrafter-eh1z`) and automated discovery (`worldcrafter-8agg`).
- Changing IndexedDB database names (`worldcrafter-*`) or breaking sync wire compatibility.

## Authority

Sumeet settled the World/Story ontology and arbitrary-folder Wiki model on 2026-12-06 (`docs/shaping/world-ontology.md`). Implementers and the mission lead may choose internal record shapes, IndexedDB schema version increments, and component layout within `DESIGN.md` and `architecture.md`. Altering the settled Diegetic/Narrative ownership boundary, breaking backward-compatible loading of existing world files/IndexedDB stores, pushing to remotes, or deploying waits for Sumeet.

## Result
