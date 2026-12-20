---
schema: atelier.item
schema_version: 3
id: worldcrafter-lelf
title: Switch and restore named worlds without losing unsaved edits
status: building
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-wjxy
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A23bd23b3-5f8c-4bb8-84ed-0a340a0fb04e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:36.409Z
---

## Goal

Let a writer create, rename and switch worlds by guarded full-page navigation. Make removal reversible, including all versions.

## Done when

- [ ] Exercise guard checks before and after flush for generation, bible saves, titles, unsent Talk, article drafts and unsaved prose. Failure leaves the current editor in place.
- [ ] Test two tabs, invalid and removed IDs, interrupted creation, failed removal, last-world recovery, restore, blocked storage and read-only roles. Bind checkout tickets, settings, history, import and tabs to their world.
- [ ] Cover keyboard and phone access and update the product and design contracts.
- [ ] When switching becomes available, replace the in-place import route with guarded creation of a fresh world. Test both empty and populated sources, read-only sources, old ?import links and removed default. Take only the new world’s writer lock for import.

## Scope

Keep sync activation in worldcrafter-zvj0. No permanent deletion.
