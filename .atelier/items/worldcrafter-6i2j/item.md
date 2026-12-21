---
schema: atelier.item
schema_version: 3
id: worldcrafter-6i2j
title: Return to a writing direction and its previews after leaving the tab
status: open
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-vfow
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:17.861Z
---

## Goal

Keep Write & revise work in the current world across tab switches, panel collapse and editor remounts. A preview must never insert into another passage.

## Ready for review

- [ ] Keep the selected action, direction, target, streaming progress, completed drafts, errors and Stop reachable when returning to a scene, article or loose document. Test an unchanged reopen and both split orders without a second send or an extra live editor.
- [ ] Recheck document, target text, block range, beat and alternative identity for Insert after passage and Keep as alternative. Refuse a changed or missing target, including an edit with the same block ID. Keep stale text copyable and discardable. Exercise failure and retry without duplicate insertion or provenance.
- [ ] Use shared guards for offscreen work, including version checkout, world departure, browser reload, automatic checkpoints during writes and Trash. Make unfinished work reachable even after the tab closes or a target disappears. Verify explicit discard releases guards, equal IDs in another world remain isolated and readers cannot mutate.
- [ ] Run `bun run check` in app.

## Scope

Provide shared ownership and cleanup for pending document tools. Keep existing presets and provenance. No cross-reload persistence of unsent work.
