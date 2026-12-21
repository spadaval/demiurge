---
schema: atelier.item
schema_version: 3
id: worldcrafter-x5h8
title: Start a scene on its page in the chosen book or chapter
status: changes_requested
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by:
- worldcrafter-m0mw
- worldcrafter-22q8
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A0a1ae77d-6809-402d-9f5b-6e74563df9e2
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:50:40.392Z
---

## Goal

Start a scene in the intended chapter and type into its title without filling in a planning form.

## Done when

- [x] From World home, Manuscript, Scene order, book and chapter pages open a kept scene document with title selected once. Preserve intentional planning without prose. Ordinary visits and Start writing on a plan keep their existing identities.
- [x] Place new scenes in the requested parent, including empty middle chapters, repeated titles, book-direct scenes, root chapters and hidden neighbors. Test generic append separately. Check canonical and visible order, folds, numbering and reader knowledge after reload.
- [x] Exercise immediate title and prose edits, split navigation, stale parent, double activation, failed batch, failure after commit, retry and reader mode. Require one scene and attached document per creation, no loose draft and no focus stolen after departure.
- [x] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Build on the existing scene and document batch and shared new-scene action. Keep existing planned scene reservations. No new scene schema.

## Report

New scene now saves the scene, placement and prose in one batch and opens a kept tab with the title selected once. The storage command resolves the current container by ID. Empty containers keep their exact boundary even when Trash hides both neighboring runs. Generic append still follows the last stored scene. Planning and Start writing keep their existing behavior.

Two immediate activations and retry after a failed document read previously created duplicate pairs. A shared operation now remembers a successful write separately from opening the editor. In Chromium at 320, 860 and 1,400px, double activation, Open saved scene by keyboard and repeating the original action each left one pair. Aborting the write and its storage retry left neither record. Retrying then created one pair. Releasing a held completion while typing a book synopsis left its text, caret and route in place.

At each width, checked an empty middle chapter, repeated titles, a root chapter, a chapter with only removed writing and a book-direct scene. Reloaded the named scenes and checked order, parents and numbering. Checked generic append from home, the rail and Scene order, plus split panes at 1,400px. Tests cover reader knowledge, stale parents, immediate prose, title selection, ordinary return, reader mode and failed reads. TypeScript, Biome and 2,540 tests across 131 files passed with `bun run check`.

These trials used synthetic local worlds. Physical phones, deployed service workers and live sync remain unverified.
