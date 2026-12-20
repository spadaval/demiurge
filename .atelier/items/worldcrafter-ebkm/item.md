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

Show eligibility and validated inventory before importing an existing file into its own new world or an empty destination.

## Done when

- [ ] Test invalid files, interruption, concurrent writes, failed import and recovery. Recheck destination safety at commit. Never overwrite an existing story or attach the source history to a copy.
- [ ] Explain JSON history limits in Settings and verify the isolated import boot path.

## Scope

Keep populated destinations protected under worldcrafter-58ir.
