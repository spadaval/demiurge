---
schema: atelier.item
schema_version: 3
id: worldcrafter-t0jq
title: Review a set of story changes and return to it after interruption
status: building
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-t6ke
- worldcrafter-70wn
implementers:
- thread:delegated-task:command%3Amcp%3Adb11e3b9-bd83-4f03-bf8e-062cea705b56%3Adelegate-task%3A7555cc5b-4cf7-4ef2-9722-f9da8ad8d19a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:23:51.059Z
---

## Goal

Give writers a readable review of the exact proposed records, changed fields and relationships, including what depends on what. Make a saved review reachable after reload.

## Done when

- [ ] Use a simulated set to test review, explicit acceptance, decline, retry and reopen through the app. Pending and failed saves, stale fields and already applied sets have distinct messages and usable focus.
- [ ] Check keyboard, narrow layouts, split panes, readers, switching worlds and Versions during acceptance. Show no raw arguments as the primary explanation. Update PRODUCT.md and DESIGN.md.
- [ ] Register open reviews and in-flight writes with the shared guard from worldcrafter-70wn. Verify refusal before and after flush. Closing a saved review releases the guard. After checkout or a world switch, stale callbacks cannot accept and reopening reads only current records.
- [ ] Run `bun run check` in app.

## Scope

Reusable review UI and service tested with a seeded proposal. Process supplies the first producer in worldcrafter-cpz8. No change to ordinary discussion policy.
