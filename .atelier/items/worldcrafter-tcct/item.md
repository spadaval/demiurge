---
schema: atelier.item
schema_version: 3
id: worldcrafter-tcct
title: Discuss only the chosen Scratchpad text and keep excerpts separate
status: building
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-cpz8
- worldcrafter-6fs0
implementers:
- thread:delegated-task:command%3Amcp%3Afc475c91-a0ad-4189-8f40-d58a38a82c1c%3Adelegate-task%3A44db7375-d2c0-451a-b6e2-009dcd1710dc
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:31:53.346Z
---

## Goal

Start an anchored discussion from the Scratchpad with a deliberate choice of a passage or the full page. Resume the same thread without exposing more of the pad. An old link alone grants no access to the source.

## Done when

- [ ] Reuse the input preview and excerpt capture from worldcrafter-cpz8 with the scope handling from worldcrafter-6fs0. Keep replies tied to the original excerpt. Show the history they send. A different excerpt starts a separate thread.
- [ ] Test a selection after a whole-page discussion, edits during a reply, lost focus, Stop, retry, reload and two panes. Inspect requests, logs and profile defaults for text outside the chosen excerpt. Do not expose Scratchpad prose to any other scope.
- [ ] Check saved tabs, old sessions, scope validation, import, Versions, read-only access and keyboard and touch controls. Update PRODUCT.md, DESIGN.md and docs/rebuild/talk-pages.md.
- [ ] Extend the new scope readers and v6 format checks to Scratchpad topics and sessions. Verify old files, mixed histories and the explicit excerpt after reload.
- [ ] Run `bun run check` in app.

## Scope

Scratchpad discussion launch, scope, excerpt and request history. Reuse the existing provider and proposal policy. No new authority to edit the story.
