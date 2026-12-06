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
lead: mcp:launch:63dce6f2ddc443f4b8a9990c45cc3465bc092a829b375e73ac37e42be158f814
planners:
- b09f3b90-2ab7-4616-b602-fea7c1ca6604
created_at: 2026-12-06T06:46:31.795633009Z
---

## Why

Started from Sumeet's direction on 2026-12-06 after testing the deployed app and completing a World ontology shaping pass (`.atelier/missions/worldcrafter-ux8o/shaping-world-ontology.md`).

Two structural seams currently undermine Demiurge's usability in real (non-demo) worlds:
1. **Two disconnected World models:** The November typed story bible (`app/src/story/`) handles plot and continuity mechanics (`Actor`, `Drive`, `Event`, `Fact`, `Count`, `Knowledge`, `Scene`, `OpenQuestion`, `Contradiction`), but has no rich prose articles or non-actor world kinds (`place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`). Meanwhile, the October `app/src/world/` (`worldEntries`) system still sits in storage with no UI to create entries and no folder hierarchy.
2. **Real worlds vs. `?demo` seam:** `app/src/app/manuscript.ts` still reads the legacy `outline` (only populated by `app/src/demo/ninefold.ts`), `app/src/app/main.tsx` gives real worlds an empty `layerSource`, and `New document` creates a loose document instead of a bible-linked scene — so real worlds lack reading order, chronology spark, and live layers.

Sumeet's settled direction (`.atelier/missions/worldcrafter-ux8o/shaping-world-ontology.md`) separates **World (diegetic truth — Wiki articles in arbitrary folders with starter folders + structured Infobox facets)** from **Story (narrative telling — Manuscript scenes + pacing/reveals/questions/contradictions)**, with **one canonical entity ID** across both sides and bidirectional World ↔ Manuscript links.

## Outcome

One canonical World + Story data model persisted through `StorageAdapter` (memory and IndexedDB) with lossless JSON export/import and sync tombstones:
- Worldbuilding lives in a real **Wiki** with arbitrary nested folders (pre-seeded once with editable starter folders, including on the existing `default` world if it has no folders yet), freeform Plate prose articles, structured Infobox facets (`Drives`, `Memberships`, `Knowledge`, atomic `Fact`s, `Events`, `Counts`), human folder/article creation and organization in the World rail, and bidirectional **"In the Manuscript"** scene-level backlinks.
- Real worlds drive the Manuscript rail, scene creation, and apparatus layers directly from the unified story store (retiring the `?demo`-only `outline` and empty `layerSource` seam and retiring legacy `WorldEntries` UI).
- Both human and Story Agent operate on the same typed Wiki/folder/entity commands and queries.

## Success criteria

- **Unified storage, migration & round-trip (`worldcrafter-htym`):** `cd app && bun run check` passes with storage contract tests (memory + IndexedDB) and lossless `world-file.ts` JSON export/import covering World folders, one-time starter-folder seeding (guarded by a persisted marker so deleted folders never re-seed), one-time migration of existing `worldEntries` into unified entities, non-actor entity refs, optional `documentId` linkage, and sync tombstones. Existing world files (versions `1–3`, `world-file.ts:60`) and IndexedDB databases (up to version `5`, `indexeddb.ts:38`) load without data loss.
- **Real-world manuscript & layers (`worldcrafter-xwae`):** Creating a scene in a fresh (non-demo) world creates a bible-linked `Scene` + Plate document, appears in reading order with chronology spark when placed in time, drives live bible apparatus layers, and does not default `Speakers` on when no speaker source exists. `cd app && bun run check` passes.
- **Agent tool parity (`worldcrafter-9tvf`):** Story Agent tools expose folder, Wiki article, non-actor entity, and scene-level backlink commands/queries with validation and headless runner tests passing.
- **Human Wiki CRUD, Article + Infobox & Backlinks (`worldcrafter-v21q`):** Humans can browse, create, rename, move, and delete Wiki folders and articles in the World rail (retiring legacy `WorldEntries` at `rail.tsx:454-500`); opening any World entity renders its Plate prose article (creating/linking `documentId` on demand), a compact structured Infobox of its diegetic facets with direct edits via `app/src/story/commands.ts`, and clickable scene-level **"In the Manuscript"** backlinks; Manuscript notes/references jump back to the Wiki article.
- **Demo & docs aligned (`worldcrafter-q2z9`):** `?demo` seeds starter folders, Wiki articles, and unified scenes without calling legacy `runOutlineCommand`, and `PRODUCT.md` + `docs/rebuild/story-model.md` document the Diegetic (World) vs. Narrative (Story) split.
- **Not proven by this mission:** The full IDE split-pane shell, vertically stacked Story/World sidebar redesign, Wikipedia-style `Talk` backstage header UI, inline `Generate next`, and collapsible `Layers ▾` belong to Mission `worldcrafter-ejbb`. Paragraph-level prose mention scanning across unlinked text remains `worldcrafter-eh1z`.

## Scope

**Enablers:**
- `worldcrafter-htym` (Walking Skeleton): Unify World Wiki entities, arbitrary nested folders, starter-folder seeding, and `worldEntries` migration in `StorageAdapter` and `app/src/story/`.
- `worldcrafter-xwae`: Migrate Manuscript rail, scene creation, and default layers off legacy `outline` / empty `layerSource` onto the unified story store.

**Delivery:**
- `worldcrafter-9tvf`: Expose World Wiki folder, article, and backlink commands/queries as typed Story Agent tools.
- `worldcrafter-v21q`: Build human Wiki folder/article tree in the World rail (retiring `WorldEntries`), Wiki Article sheet with Plate prose, structured Infobox with direct edits, and bidirectional scene-level Manuscript backlinks.
- `worldcrafter-q2z9`: Migrate `?demo` seed and docs (`PRODUCT.md`, `docs/rebuild/story-model.md`) to the unified World/Story model.

**Out of scope:**
- Generic IDE split-pane shell, vertically stacked Story+World sidebar, Settings page, Talk backstage header, inline `Generate next`, and collapsible `Layers ▾` (Mission `worldcrafter-ejbb`).
- Alias-based prose entity recognition and paragraph-level mention scanning (`worldcrafter-eh1z`) and automated discovery (`worldcrafter-8agg`).
- Changing IndexedDB database names (`worldcrafter-*`) or breaking sync wire compatibility.

## Authority

Sumeet settled the World/Story ontology and arbitrary-folder Wiki model on 2026-12-06 (`.atelier/missions/worldcrafter-ux8o/shaping-world-ontology.md`). Implementers and the mission lead may choose internal record shapes, IndexedDB schema version increments, starter-folder names (ordinary editable folders), and component layout within `DESIGN.md` and `architecture.md`. Altering the settled Diegetic/Narrative ownership boundary, breaking backward-compatible loading of existing world files (v1–v3) or IndexedDB stores (up to v5), pushing to remotes, or deploying waits for Sumeet.

## Plan responses

- 1-pw7v.1: fixed in 1f4db92e20557f19d4da9baba5cd168471c4b05e
- 1-pw7v.2: fixed in 1f4db92e20557f19d4da9baba5cd168471c4b05e
- 1-pw7v.3: fixed in 1f4db92e20557f19d4da9baba5cd168471c4b05e
- 1-pw7v.4: fixed in 1f4db92e20557f19d4da9baba5cd168471c4b05e
- 1-pw7v.5: fixed in 1f4db92e20557f19d4da9baba5cd168471c4b05e
- 1-pw7v.6: fixed in 1f4db92e20557f19d4da9baba5cd168471c4b05e
- 1-xc01.1: fixed in 1f4db92e20557f19d4da9baba5cd168471c4b05e

## Result

Closed on 2026-12-06. A fresh GPT-6.1 Sol thread that wrote none of the changes verified `master` at `3b3ed33` end to end, in headless Chrome against the production build, with its own fixtures and a scripted model endpoint. It found no new blocker. What it saw, by criterion:

- **Unified storage, migration and round-trip: delivered on one device.** `cd app && bun run check` passes with 2,003 tests and 0 failures, the storage contract on both adapters included. World files of versions 1 to 3 and IndexedDB databases of versions 1 to 5 loaded with every original record kept, seeded the seven starter folders once, and round-tripped their migrated articles through export and import. All seven starter folders, once deleted, stayed deleted after a reload, with seven tombstones stored. Across devices one case is not delivered: see the first line under "Not done".
- **Real-world manuscript and layers: delivered.** A fresh non-demo world creates a linked Scene and Plate document from "New scene". Two scenes appear in reading order, and placing them in 1954 and 1950 produces the chronology spark and "4 years before" in the apparatus. A bible change updates the layers without a reload. Speakers starts off. `bun run measure:layers` passes in all three layouts: 0 px of prose movement, and the slowest layer toggle took 32.3 ms from click to paint.
- **Agent tool parity: delivered.** A headless runner session completed seven tool calls in a row: create a folder, create an entity, `fileArticle`, link an article document, link a scene, query backlinks, query the Wiki. The validation and runner tests pass in the full check.
- **Human Wiki CRUD, Article, Infobox and backlinks: delivered.** In the browser: created nested folders and a place article, moved and renamed both, wrote prose, edited a fact, and reloaded with all of it kept. Deleting a folder that held an article kept the article. Deleting the article kept its prose document. "In the Manuscript" opened the scene, and the scene's gloss reference opened the article again.
- **Demo and docs aligned: delivered.** `?demo` storage holds seven starter folders, six articles and eight linked scenes, with the legacy outline, timeline and world-entry collections empty and the real database untouched. `PRODUCT.md` and `docs/rebuild/story-model.md` describe World as diegetic and Story as narrative.

The verification did not use a deployed Worker, a real model provider, other browsers, or Sumeet's own databases.

**Changes to the plan.** `worldcrafter-v21q` was split: the rail's folder and article tree, which the fourth criterion credits to `worldcrafter-v21q`, was built as `worldcrafter-okua`. `worldcrafter-6xqh` (a title draft lost when an editor moves between panes) and `worldcrafter-hhu0` were added and merged. `architecture.md` §5 (a linked record owns its name) and decisions 6 and 7 were written during the mission.

**Not done, and why.**

- **A second device can keep two records for one legacy entry** (`worldcrafter-zvj0`, decision 7). If a device receives another device's migration before running its own, a legacy entry's new record and a same-named actor it already had stay separate. The verifier reproduced it with the sync client on both adapters. `worldcrafter-htym` merged past this finding (`3-wpul.1`) because nothing in the app calls `syncWorld` yet. `worldcrafter-zvj0` carries a Done when line for it and must not ship sync without it.
- **A build older than this one may refuse a story holding the new record kinds** (decision 6). Accepted: the app is one deployed build, and the world file stays readable.
- **A draft left by a removed scene keeps its last stored title, not the scene's name** (`worldcrafter-mxoa`). Copying the name wrote the whole document and could overwrite saved prose, so the copy was withdrawn.
- **The story agent links an article's document but cannot read or write its prose** (`worldcrafter-h0zg`), and the story CLI has no Wiki commands (`worldcrafter-ao75`). Neither was in the criteria.
- **An actor's sheet no longer lists Touches / Touched by.** The Infobox and backlinks replaced it. Counts show in the Infobox only when a fact names them with the article.
- **The demo's note on Kesh offers an article he already has** (`worldcrafter-lc8o`), deferred from `worldcrafter-q2z9`'s review.
- **Short names are no longer marked as mentions** ("Ardelia", "Aldric"), because the bible keeps no aliases. That is recognition, `worldcrafter-eh1z`.

**Review pace.** 19 rounds for 8 items, 2.4 each. A reviewer took 3 minutes a round at the median and 16 at most. Rounds after the first found 10 new findings, 9 of them to fix now. `worldcrafter-xwae` took five rounds and `worldcrafter-htym` three; both reached the cap and were ruled on in `notes.md`.
