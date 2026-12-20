---
schema: atelier.item
schema_version: 3
id: worldcrafter-rlne
title: Migrate complete telling order to durable books and chapters
status: open
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-ebkm
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:37.450Z
---

## Goal

Give books and chapters durable IDs, titles, synopsis or notes, status and optional word targets. Preserve Story.scenes as the single telling order.

## Done when

- [ ] Migrate complete legacy runs deterministically and idempotently. Test empty, unnamed, repeated and unassigned cases, including planned scenes, and atomic moves with membership, knowledge and disclosure checks.
- [ ] Round-trip old and new data through both adapters, JSON, CLI, agent commands, demo, checkout and bundle import. Keep legacy outline and timeline records.

## Scope

Coordinate command registration with worldcrafter-ao75. Keep older checkpoint manifests readable.
