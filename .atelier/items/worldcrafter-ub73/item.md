---
schema: atelier.item
schema_version: 3
id: worldcrafter-ub73
title: See how many words are in this scene, chapter and book
status: building
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-rub3
implementers:
- thread:delegated-task:command%3Amcp%3A628e6bde-8259-4035-b478-fb46cba7805c%3Adelegate-task%3Af4107da4-db9f-4cee-a079-eb769c0294e0
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:41.272Z
---

## Goal

See the manuscript word count beside the scene, chapter or book being worked on. Explain each scope through actual membership, including zero-word plans and unfiled writing.

## Ready for review

- [ ] Show a word count for a planned or written scene on its scene record, for written scene prose on the writing page, and on book and chapter pages. Use the shared workspace writing view. Opening a count must never create prose, write a record, start a request or initiate another scan per page.
- [ ] Compare the four scopes with hand counts. Include repeated book, chapter and scene names, an empty chapter, a planned scene, direct book prose, an independent chapter and an unassigned scene. Match the actual active scene IDs on each page once, even for split groups and missing or conflicting parents. Keep the placement warning and telling order intact. Exclude all other writing.
- [ ] Show the writer's live count across panes and the reader's saved count with access to refresh. Exercise typing, Undo, a change of alternative, a pending first link, a move, removal, restoration and reload. Preserve first-character entry, caret and selection, scene numbering and all four document tools. Keep counts off the rail.
- [ ] Exercise singular, zero, approximate and incomplete counts. A missing or disputed scene body or interrupted generation affects its own scopes. An unrelated missing page must leave a complete scope usable. Distinguish unconfirmed recovery, unsaved writing and failed saves. While a closed document awaits save validation, show that the count is being checked on World home and affected pages. Reserve read failure advice for actual failures. Check read failure and retry without showing a previous total as current or naming hidden material.
- [ ] Cover the scope calculation and mounted pages with tests. Check narrow layouts, long titles, keyboard and reader access. Update `PRODUCT.md` and `DESIGN.md`. Run `bun run check` in `app`.

## Scope

Use the shared service on the scene record, scene prose and container pages. Exercise repeated names, direct book scenes, empty chapters, missing parents and moves without double counting. Check incomplete totals, live and saved views, narrow widths, keyboard, readers and split panes. Preserve first typing, scene numbering, selection and toolbar geometry. Update product and design notes.
