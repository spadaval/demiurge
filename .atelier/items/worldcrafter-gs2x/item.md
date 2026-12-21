---
schema: atelier.item
schema_version: 3
id: worldcrafter-gs2x
title: Return to an unfinished Bookkeeping review without running it again
status: building
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-kd6e
- worldcrafter-6i2j
implementers:
- thread:delegated-task:command%3Amcp%3A098a6f77-9cba-428f-a267-f906a953b5d8%3Adelegate-task%3A0dd6f5f4-6b0e-4c71-8a7c-a302650f15d0
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:18.410Z
---

## Goal

Retain pending suggestions and their original approval checks in the same workspace, even when the last visible editor for that document unmounts.

## Ready for review

- [ ] A writer returning during collection, review or Apply can see pending status and reach Stop or the same result. Returning never starts a second request or write. Keep opt-in limits intact.
- [ ] Use the same recovery entry and Trash rules as worldcrafter-6i2j. Protect active operations, hide idle removed material, allow explicit discard and refuse a restored or superseded review. Verify release of departure guards.
- [ ] Run `bun run check` in app.

## Scope

Use the shared document work lifetime and the guarded Bookkeeping action. No new saved sessions, durable background tasks or repeated model calls on return.
