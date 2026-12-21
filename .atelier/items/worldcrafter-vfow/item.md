---
schema: atelier.item
schema_version: 3
id: worldcrafter-vfow
title: Keep the first letter in place and track passage anchors without opening tools
status: building
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Afea14243-1bf8-4ff6-9b4f-7c2edb33c10f%3Adelegate-task%3A116ade2c-c884-4007-babd-fc10099bfb63
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:17.186Z
---

## Goal

A writer can start an article and keep typing without the first save shifting the text. Beat assignments and alternatives follow edits even if DocumentTools never renders.

## Ready for review

- [ ] Compare caret and prose positions before, during and after first save, delayed ownership refresh, failure and retry at 320, 860 and desktop widths. Keep focus, selection and all typed words in one document. Check long titles, both split orders, the mirror and the read-only view.
- [ ] With no toolbar mounted, delay the annotation read, split and join paragraphs, undo and redo, save and reopen. Verify beat inheritance, block and inline alternatives, one observer per writable session and cleanup after release. Exercise the first article editor handoff, read failure and a document with no annotations.
- [ ] Keep Outline & versions, Write & revise, Links & citations and Bookkeeping keyboard reachable without crowding out Night Edition. Update PRODUCT.md and DESIGN.md.
- [ ] Run `bun run check` in app.

## Scope

Article layout and passage tracking for editable documents. No new document on merely opening an article, no change to stored anchor formats or Scratchpad tools.
