---
schema: atelier.item
schema_version: 3
id: worldcrafter-x5h8
title: Start a scene on its page in the chosen book or chapter
status: building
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

- [ ] From World home, Manuscript, Scene order, book and chapter pages open a kept scene document with title selected once. Preserve intentional planning without prose. Ordinary visits and Start writing on a plan keep their existing identities.
- [ ] Place new scenes in the requested parent, including empty middle chapters, repeated titles, book-direct scenes, root chapters and hidden neighbors. Test generic append separately. Check canonical and visible order, folds, numbering and reader knowledge after reload.
- [ ] Exercise immediate title and prose edits, split navigation, stale parent, double activation, failed batch, failure after commit, retry and reader mode. Require one scene and attached document per creation, no loose draft and no focus stolen after departure.
- [ ] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Build on the existing scene and document batch and shared new-scene action. Keep existing planned scene reservations. No new scene schema.
