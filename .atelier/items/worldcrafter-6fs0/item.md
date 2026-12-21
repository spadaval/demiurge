---
schema: atelier.item
schema_version: 3
id: worldcrafter-6fs0
title: Bring active article, chapter and chosen Scratchpad text into discussions
status: open
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-598n
- worldcrafter-cpz8
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:23:42.796Z
---

## Goal

Discuss the current writing without copying it into a question. Include linked article prose and allow a chapter or the chosen Scratchpad text as the subject.

## Done when

- [ ] Test scope records, saved links, validation and captured requests with simulated models. Cover active chapters with repeated names, planned scenes, unassigned material, article aliases, missing or removed owners and stale passage quotes.
- [ ] Require explicit choice for Scratchpad text. Reuse the reviewed payload boundaries of Process, isolate different excerpts and keep topic text out of profile defaults. Keep old scope readers, session prompts, tabs, JSON and Git history working.
- [ ] Exercise anchored launch, focus, preview, unsaved text, narrow widths and read-only access. Update PRODUCT.md, DESIGN.md and docs/rebuild/talk-pages.md.
- [ ] Run `bun run check` in app.

## Scope

Context, scope, entry points and links. Leave navigation consolidation to worldcrafter-owhi.
