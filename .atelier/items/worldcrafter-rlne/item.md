---
schema: atelier.item
schema_version: 3
id: worldcrafter-rlne
title: Migrate complete telling order to durable books and chapters
status: building
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-wjxy
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A63831297-0464-4b71-89c7-56c8c82c68e5
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:37.450Z
---

## Goal

Give books and chapters durable IDs, titles, synopsis or notes, status and optional word targets. Preserve Story.scenes as the single telling order.

## Done when

- [ ] Persist an empty book and three empty chapters without placeholder scenes. Move them around populated siblings and verify IDs and placement after migration of a neighboring legacy run, JSON round trip, checkout and a second load. Sibling placement orders empty containers only. A move updates membership and the affected Story.scenes range atomically, leaving telling order unchanged for an empty move.
- [ ] Verify that unsupported record kinds fail visibly without rewriting the story. Explain how to reload a stale tab and retain an old-format backup before migration.
- [ ] Migrate complete legacy runs deterministically and idempotently. Test empty, unnamed, repeated and unassigned cases, including planned scenes, and atomic moves with membership, knowledge and disclosure checks.
- [ ] Round-trip old and new data through both adapters, JSON, CLI, agent commands, demo, checkout and bundle import. Keep legacy outline and timeline records.
- [ ] Exercise the story v1 to v2 boundary, including pure reads, atomic first persistence, empty containers and second load. Test setSceneChapter, moveScene and addSceneWithDocument as specified in decisions.md. Keep the world envelope at v3.

## Scope

Coordinate command registration with worldcrafter-ao75. Keep older checkpoint manifests readable.
