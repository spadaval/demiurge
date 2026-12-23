---
schema: atelier.item
schema_version: 3
id: worldcrafter-2zwj
title: Keep the earlier text as an alternative when regenerating in a document
status: open
mission: worldcrafter-cele
labels: []
priority: high
blocked_by:
- worldcrafter-cphx
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:52.110Z
---

## Goal

Regenerating in a document keeps the earlier text one step away, as it already does in a story tree. Today the old text goes into an archive no screen can open.

## Done when

- [ ] Regenerating AI text in a document keeps each earlier result as an alternative in the same place, including the writer's edits to it. The writer can go back and forth, and regenerate again from any of them.
- [ ] Each result keeps the link to its own request.
- [ ] A regeneration that is stopped, fails or is deleted midway leaves the earlier text as it was, with nothing lost.
- [ ] Accepting one result makes it ordinary text. The others remain available as alternatives until the writer discards them, and history has them after that.
- [ ] Undoing a regeneration restores exactly what was there before it.
- [ ] Text in the old archive becomes an alternative where its passage still exists, and otherwise stays reachable from the document's history.
- [ ] Nothing new is written to the archive. AI text undone or redone in the editor doesn't lose its request (the cases noted on worldcrafter-yx9v on 2026-10-17 and 2026-10-18).
- [ ] Alternatives never appear in the manuscript, word counts, download or model requests, as now.
- [ ] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: AI segments in documents, and passage alternatives. Out: story trees, and generating several results at once.
