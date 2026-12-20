---
schema: atelier.item
schema_version: 3
id: worldcrafter-22q8
title: Read and edit a book or chapter before it has prose
status: building
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by:
- worldcrafter-5cci
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A13923b02-efd4-43da-a10c-76f6901d448f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:49:32.319Z
---

## Goal

Open an empty or populated book or chapter as a planning page without losing the place in the outline.

## Done when

- [ ] Give books and chapters separate durable sheet routes and titles. Separate opening from folding, editing, moving and drag. Verify title repeats, saved splits, Back, removed or missing parents, and independent folds and keyboard moves.
- [ ] Display child chapters, planned and written scenes in the same active order and numbering as Manuscript. Check direct book scenes, root chapters, unassigned scenes and a chapter with only removed scenes. Keep conflict fallbacks visible and safe.
- [ ] Edit and clear supported titles, synopsis, notes, status, word target and book craft fields. Test invalid targets, failed and pending edits, two panes, reload and read-only mode. Leave telling order and reader knowledge intact.
- [ ] Use existing planning and first-prose actions from the page. Plan three empty chapters, move one, start writing on an existing plan in the middle one and verify its original ID and one document after reopening.
- [ ] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Keep the outline planner and existing scene inspection. Direct creation of a fresh written scene follows in worldcrafter-x5h8.
