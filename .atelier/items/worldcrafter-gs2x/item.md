---
schema: atelier.item
schema_version: 3
id: worldcrafter-gs2x
title: Return to an unfinished Bookkeeping review without running it again
status: open
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-kd6e
- worldcrafter-6i2j
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:18.410Z
---

## Goal

Retain pending suggestions and their original approval checks in the same workspace, even when the last visible editor for that document unmounts.

## Ready for review

- [ ] Leave during collection, after review and during Apply. Return from another page, a split pane and a closed tab. Preserve progress, Stop, evidence, dismissal, applied outcomes, retry errors and unchanged review targets. Assert provider and write counts.
- [ ] Verify stale refusal after editing the summary or prose elsewhere, switching alternatives, losing the owner or restoring from Trash. Exercise explicit discard, readers, duplicate IDs across worlds, reload and checkout guards, teardown and bounded opt-in review without offscreen starts or resets on remount.
- [ ] Run `bun run check` in app.

## Scope

Use the shared document work lifetime and the guarded Bookkeeping action. No new saved sessions, durable background tasks or repeated model calls on return.
