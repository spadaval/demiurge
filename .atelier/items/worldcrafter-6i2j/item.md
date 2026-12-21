---
schema: atelier.item
schema_version: 3
id: worldcrafter-6i2j
title: Return to a writing direction and its previews after leaving the tab
status: building
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-vfow
implementers:
- thread:delegated-task:command%3Amcp%3Abadcd87d-f73e-46ce-92ad-4b44a3d2e621%3Adelegate-task%3A0b76bba2-bd63-4d1b-b555-aa3e7dc862b2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:17.861Z
---

## Goal

Keep Write & revise work in the current world across tab switches, panel collapse and editor remounts. A preview must never insert into another passage.

## Ready for review

- [ ] Attach an independent pending review alongside a writing draft in one document. Remount both, retrieve their separate state without sending, and discard one without clearing the other or its guard. A test payload can stand in for Bookkeeping until worldcrafter-gs2x.

- [ ] Keep the selected action, direction, target, streaming progress, completed drafts, errors and Stop reachable when returning to a scene, article or loose document. Test an unchanged reopen and both split orders without a second send or an extra live editor.
- [ ] Recheck document, target text, block range, beat and alternative identity for Insert after passage and Keep as alternative. Refuse a changed or missing target, including an edit with the same block ID. Keep stale text copyable and discardable. Exercise failure and retry without duplicate insertion or provenance.
- [ ] Use shared guards for offscreen work, including version checkout, world departure, browser reload, automatic checkpoints during writes and Trash. Make unfinished work reachable even after the tab closes or a target disappears. Verify explicit discard releases guards, equal IDs in another world remain isolated and readers cannot mutate.
- [ ] Preserve the exact source of an anchored beat even when the excerpt is empty. Indicate pending work on the collapsed toolbar. From World home reopen the right tool directly, including Stop during a run.
- [ ] Refuse removal during an affected operation. Allow it for idle tool work when other guards permit. Keep an offscreen recovery entry on World home with only restore guidance and discard while the source is in Trash. After restoration, offer copy or discard and refuse use of the old target. Test removal rollback and orphan cleanup.
- [ ] Run `bun run check` in app.

## Scope

Provide shared ownership and cleanup for pending document tools. Keep existing presets and provenance. No cross-reload persistence of unsent work.
