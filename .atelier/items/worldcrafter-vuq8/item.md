---
schema: atelier.item
schema_version: 3
id: worldcrafter-vuq8
title: Give the World Scratchpad an isolated owner through save and restore
status: open
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-rlne
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:39.174Z
---

## Goal

Keep one autosaved World Scratchpad outside ordinary drafts and automatic model context.

## Done when

- [ ] Create lazily under the reserved document ID in decisions.md. Test concurrent offline creation, conflicting legacy document IDs, conflict snapshots, partial sync, direct routes and stale tabs.
- [ ] Prove unique ownership, recovery after failed writes, sync record coverage, JSON and history round trips and exclusion from active manuscript and model inputs.

## Scope

Include route, tab, Drafts, owner and request-builder guards. No Process or discussion UI.
