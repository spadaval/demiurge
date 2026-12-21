---
schema: atelier.item
schema_version: 3
id: worldcrafter-t6ke
title: Stage linked story edits and apply the reviewed set once
status: building
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-a8dl
implementers:
- thread:delegated-task:command%3Amcp%3Ad4546895-dfb1-4263-9a29-95a297abd816%3Adelegate-task%3A906ea3a5-31e5-4738-9e3e-3924746fc45f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:23:42.269Z
---

## Goal

Stage one connected set of typed story commands. Let the writer accept all or decline all. No partial story changes or regenerated identities.

## Done when

- [ ] Stage a person, organisation, membership, fact and drive using stable references. Resolve forward references. Refuse invalid, missing, duplicate or cyclic dependencies, unoffered commands and unknown schemas without story changes.
- [ ] Test the target field against its review baseline under the writer queue. Preserve unrelated changes. Refuse stale references, Trash and identity reuse. Save the applied outcome and story together. Test restart, failure, cancellation and double acceptance on both adapters.
- [ ] Prove saved and pending sets survive JSON import into a new world, Git checkout and reopen. Keep old fixtures readable and prevent legacy resume from running a pending set. Document the contract and version decisions.
- [ ] Use the separate versioned proposal kind with stage mode from decisions.md. Prove interrupted staging, ordinary resume and replay cannot turn a staged call into a live one. The legacy v1 session list and step log still read alongside it.
- [ ] Collect a bounded multi-step run with mixed queries and mutations. Validate caller-supplied canonical IDs across steps and simulate the whole set. Test that pause, failure, step limit, Stop and replay never make partial output acceptable. Preserve v1 sessions and steps and the current outer format for inert proposal records.
- [ ] Run `bun run check` in app.

## Scope

Shared proposal validation, persistence, agent integration and story transaction. Keep the review UI, new sources and bookkeeping separate.
