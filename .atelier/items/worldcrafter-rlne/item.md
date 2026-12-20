---
schema: atelier.item
schema_version: 3
id: worldcrafter-rlne
title: Migrate complete telling order to durable books and chapters
status: changes_requested
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-wjxy
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A63831297-0464-4b71-89c7-56c8c82c68e5
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:37.450Z
---

## Goal

Give books and chapters durable IDs, titles, synopsis or notes, status and optional word targets. Preserve Story.scenes as the single telling order.

## Done when

- [x] Persist an empty book and three empty chapters without placeholder scenes. Move them around populated siblings and verify IDs and placement after migration of a neighboring legacy run, JSON round trip, checkout and a second load. Sibling placement orders empty containers only. A move updates membership and the affected Story.scenes range atomically, leaving telling order unchanged for an empty move.
- [x] Verify that unsupported record kinds fail visibly without rewriting the story. Explain how to reload a stale tab and retain an old-format backup before migration.
- [x] Migrate complete legacy runs deterministically and idempotently. Test empty, unnamed, repeated and unassigned cases, including planned scenes, and atomic moves with membership, knowledge and disclosure checks.
- [x] Round-trip old and new data through both adapters, JSON, CLI, agent commands, demo, checkout and bundle import. Keep legacy outline and timeline records.
- [x] Exercise the story v1 to v2 boundary, including pure reads, atomic first persistence, empty containers and second load. Test setSceneChapter, moveScene and addSceneWithDocument as specified in decisions.md. Keep the world envelope at v3.

## Scope

Coordinate command registration with worldcrafter-ao75. Keep older checkpoint manifests readable.

## Report

Books and chapters now retain their identities before any prose exists. Story v2
stores containers and scene membership by ID while Story.scenes remains the only
telling order. The world-file envelope remains v3.

The v1 reader migrates complete contiguous runs, including planned scenes,
repeated or blank titles, unassigned scenes and root chapters. It derives stable
namespaced IDs without writing. Writer preparation persists the marker, containers
and membership together with Wiki preparation; a successful CLI edit also saves
v2. Unsupported or mixed-version record kinds refuse before any rewrite. Direct
saves retain the existing duplicate-record diagnostic.

Shared commands create, update and move books and chapters, including empty ones.
Populated moves update membership and telling order in one storage batch. Empty
placement resolves a scene anchor to its direct sibling's start and stays within
its parent after that parent moves. Empty sibling order never reorders populated
scenes. Explicit scene moves require both destination memberships; positional
moves and legacy title edits refuse splits. New prose inherits the last scene's
IDs atomically with its document.

The CLI and agent register the same commands. Demo data uses explicit container
IDs. Existing manuscript labels, inspector packaging and drag guards use IDs;
planning rows and fold changes remain worldcrafter-1p7u. The mission lead confirmed
that worldcrafter-ao75 is inactive, so CliCommandType remains for that item's Wiki
CLI work. Authored timestamps remain worldcrafter-uqj7, as confirmed by the lead.
PRODUCT.md, DESIGN.md, the history and story-model docs link the new container
contract, which also explains stale-tab reloads and keeping an old-format backup.

Validation: focused container and inspector regressions pass (40 tests). The
container suite covers both adapters, pinned legacy world JSON, v2 JSON,
read-only migration, a failed first batch, an unchanged second save, empty
placement and reload, failed atomic moves, knowledge and disclosure, legacy title
commands, new prose, old/new checkpoints, bundle import and CLI/agent edits.
The inspector test now checks a valid within-book move and a named, writer-facing
refusal for the old move that would split a book. The lead confirmed this behavior.
Final validation: bun run check in app passed TypeScript, Biome (344 files) and
2,254 tests across 121 files. git diff --cached --check and atelier check --staged
passed. No heavy builds, dev servers, watch commands, deployment or pushes ran.

Limits: this is synthetic local verification. It does not prove live cross-device
sync or recovery after a device wipe. This implementation starts no browser or dev
server; the mission lead owns browser verification and independent review.

Next reviewer task: run atelier review worldcrafter-rlne in a fresh Gemini 4 Neon
reviewer thread, inspect the full staged/submitted change against every Done when
line and the agreed decisions, and run bun run check in app. Focus on v1/v2 read
and write boundaries, unsupported/mixed records, empty parent/sibling placement
after moves, atomic memberships/order, disclosure, both adapters, CLI/agent/demo
and old/new checkout and bundle compatibility. Record findings and atelier verdict.
Do not implement planning UI, merge, push or deploy; return the review to the lead.
