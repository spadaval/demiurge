---
schema: atelier.item
schema_version: 3
id: worldcrafter-ebkm
title: Preview imports and open a backup in a separate world
status: open
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-lelf
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:36.939Z
---

## Goal

Show the validated file inventory and the new world name before creating a separate world. Make clear the current world stays untouched.

## Done when

- [ ] Test invalid files, interruption, concurrent writes, failed import and recovery. Check that repeated imports allocate distinct IDs. Refuse any existing target, even an empty world. Cancellation leaves no new world. Never overwrite an existing story or attach the source history to a copy.
- [ ] Explain JSON history limits in Settings and verify the isolated import boot path.
- [ ] Check keyboard use and narrow widths through 860px. Update PRODUCT.md and DESIGN.md.

## Scope

No in-place import, merge, replacement or automatic removal (worldcrafter-58ir). Preserve the guarded import path from worldcrafter-lelf.
