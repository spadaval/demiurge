---
schema: atelier.item
schema_version: 3
id: worldcrafter-wjxy
title: Open legacy worlds under stable identities and pin compatibility fixtures
status: building
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Afac418fb-6827-448b-a051-0b35bdb8dde2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:02:58.533Z
---

## Goal

Keep the writer’s original world accessible through the same startup path that future worlds will use. Capture compatibility evidence before changing story formats.

## Done when

- [ ] Exercise a pre-change world through memory and IndexedDB, older JSON versions, a pre-change Git bundle and checkout. Verify prose, links, legacy outline and timeline, and include planned scenes. Pin inputs independently of the new serializer.
- [ ] Cover lighthouse.story.json, the seeded demo, CLI and agent commands. Keep demo state in memory.
- [ ] Register default exactly once without copying or clearing data. Test concurrent opens, reopen, registration failure and the original database, writer lock, settings, tabs and history. Test bare and explicit ?world= URLs, including invalid input. Preserve the single-world import path until the switcher lands.
- [ ] Prove missing registered databases fail visibly on normal open, reconnect, import and History open. Only first use or deliberate creation can initialize a database.
- [ ] Allocate immutable IDs accepted by WORLD_ID_PATTERN. Store display names outside versioned Story and prove an old checkout leaves the name intact.
- [ ] Document the storage contract and run bun run check from app.
- [ ] Record the new-world-only JSON decision (worldcrafter-58ir) in DESIGN.md, distinguishing the existing single-world behavior from the multi-world release.

## Scope

The mission decisions contain the storage contract. Keep the switcher and new story formats separate. Check worldcrafter-a8v5 before extending any collection.
