---
schema: atelier.item
schema_version: 3
id: worldcrafter-g7yj
title: Recheck saved decisions before retrying a write after reconnect
status: building
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa35192fb-da70-426b-8bb8-d63f1327c956%3Adelegate-task%3A832f6f26-deb0-40a4-9caa-930de0ef64b2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T11:08:07.672Z
---

## Goal

Protect story approvals when storage reopens. A failed batch can retry after the writer has closed the review. A local probe at 3f6b3da closed the review after the first batch failed and before reopen finished. Both Accept and Decline still committed in memory and simulated IndexedDB.

## Ready for review

- [ ] Exercise a saved story review through connected storage. Fail the first batch before it writes, hold reopen, close the review, then resume. Both decisions must leave the proposal pending and the story untouched. Repeat with a changed scope and with a still-valid review.
- [ ] Keep the same story writer queue across reconnect. Check the review, active version and exact proposal before another write. Cover a changed target, lost acknowledgement after commit, a second failure and a deliberate retry. Never undo a committed change, replay stale writes or duplicate an accepted effect.
- [ ] Provide a way to check live editor state immediately before a guarded write, including after reconnect, for worldcrafter-kd6e. Verify operation guards, read-only refusal, visible recovery, refresh and normal document saves. Keep the ordinary reconnect policy for unguarded writes.
- [ ] Run `bun run check` in app and document how the story writer handles an uncertain outcome.

## Scope

Story transactions and connected storage, including saved review decisions. No changes to ordinary discussion tool policy, provider calls, model privileges or file formats.
