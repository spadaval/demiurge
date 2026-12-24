---
schema: atelier.item
schema_version: 3
id: worldcrafter-qzzq
title: Sync the requests and agent sessions behind the text
status: building
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-avfl
implementers:
- thread:delegated-task:command%3Amcp%3A31ef2ea2-690a-4e2c-840c-9612726d3da6%3Adelegate-task%3A47b51efa-36af-41da-81e3-624a60708802
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:04.503Z
---

## Goal

On either device the writer can see what was sent to the model for a passage, and carry on a discussion started on the other.

## Done when

- [ ] First, the size of the requests and sessions in a simulated heavy year with realistic context is measured, compressed, and recorded in `docs/rebuild/sync.md`. If the server total would pass 300 MB, stop and bring Sumeet the figures with choices, such as a bucket for request bodies, fetching only on demand, or a paid plan.
- [ ] Stored requests and agent sessions reach every device, after the writing they explain and without delaying it.
- [ ] Two devices that carry on one discussion while apart lose no message and no agent step from either, and never write the same session (decision 10).
- [ ] A link whose target hasn't arrived says which device it is on. After a full sync no link leads nowhere.
- [ ] `cd app && bun run check` passes.

## Scope

The lead completes this list once worldcrafter-avfl has landed. Out: thinning or deleting old requests.
