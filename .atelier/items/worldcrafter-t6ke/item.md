---
schema: atelier.item
schema_version: 3
id: worldcrafter-t6ke
title: Stage linked story edits and apply the reviewed set once
status: changes_requested
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-a8dl
implementers:
- thread:delegated-task:command%3Amcp%3Ad4546895-dfb1-4263-9a29-95a297abd816%3Adelegate-task%3A906ea3a5-31e5-4738-9e3e-3924746fc45f
- thread:delegated-task:command%3Amcp%3A440bbef3-2d40-4ec2-84b6-d589c297c712%3Adelegate-task%3A9b8a59d2-b7df-42c2-bc34-39f4c1ef5ad5
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:23:42.269Z
---

## Goal

Stage one connected set of typed story commands. Let the writer accept all or decline all. No partial story changes or regenerated identities.

## Done when

- [x] Stage a person, organisation, membership, fact and drive using stable references. Resolve forward references. Refuse invalid, missing, duplicate or cyclic dependencies, unoffered commands and unknown schemas without story changes.
- [x] Test the target field against its review baseline under the writer queue. Preserve unrelated changes. Refuse stale references, Trash and identity reuse. Save the applied outcome and story together. Test restart, failure, cancellation and double acceptance on both adapters.
- [x] Prove saved and pending sets survive JSON import into a new world, Git checkout and reopen. Keep old fixtures readable and prevent legacy resume from running a pending set. Document the contract and version decisions.
- [x] Use the separate versioned proposal kind with stage mode from decisions.md. Prove interrupted staging, ordinary resume and replay cannot turn a staged call into a live one. The legacy v1 session list and step log still read alongside it.
- [x] Collect a bounded multi-step run with mixed queries and mutations. Validate caller-supplied canonical IDs across steps and simulate the whole set. Test that pause, failure, step limit, Stop and replay never make partial output acceptable. Preserve v1 sessions and steps and the current outer format for inert proposal records.
- [x] Run `bun run check` in app.

## Scope

Shared proposal validation, persistence, agent integration and story transaction. Keep the review UI, new sources and bookkeeping separate.

## Report

Story edits can now be collected across a bounded run and accepted as one
connected set. The live runner and ordinary session policy are unchanged.

- Added the separate `proposal` agent-record kind, v1 payload and stage mode.
  Requests are durable before sending. Calls never enter live session or step
  records. Every load validates identity, mode, schema, offered commands and
  completed review effects. Incomplete attempts cannot be accepted or replayed
  into a review; retries need a fresh run ID.
- Added strict command parsing, forward dependency resolution, same-target
  edit ordering and complete simulation through the canonical command path.
  The supported mutation vocabulary is explicit in `PROPOSAL_MUTATIONS`.
  Missing references, collisions, cycles and invalid or unoffered calls
  leave no acceptable subset.
- Acceptance and decline use the existing story writer queue through
  `transactStory`. Field baselines include absence and no-op edit intentions,
  endpoint identity and identifying text, ownership and Trash. Unrelated
  edits survive. Applied story records and the outcome commit in one batch.
  Competing accepts are idempotent; decline and Stop cannot be overwritten
  by a late staging answer.
- Added an optional generation to stored story envelopes. Edits retain it;
  recreation replaces it even at the same timestamp with identical values.
  Legacy records keep their absent marker on edits. JSON and Git preserve
  generations. The canonical story, v1 live logs and current outer world
  formats remain in place.
- Documented the API, command limits, snapshots, review effects, compatibility
  and caller responsibilities in `docs/rebuild/story-proposals.md`, linked
  from the story-agent documentation.

### Checks

`NODE_OPTIONS=--max-old-space-size=4096 bun run check` passed on the final code:
typechecking, Biome (384 files), and 2,643 tests across 134 files, with zero
failures. The proposal suite contributes 68 tests. `atelier check`,
`atelier check --staged` and `git diff --check` passed. All providers are simulated.
The focused suite covers both memory and IndexedDB: five linked creates with
fact and membership references first across mixed steps; stale names and
fields; unrelated target and endpoint notes; ownership, Trash and fixed-clock
identity reuse; before/after-commit interruption and clone abort; competing
accepts and declines; durable in-flight and interrupted staging; Stop while
publication waits; provider failure, pause, truncation and step limit; private
snapshot queries and isolated replay; JSON import, Git tree/commit round trips,
actual IndexedDB Git checkout and reopen; and v1 session/step coexistence.

### Remaining limits

This item exposes the shared service, without review controls or Scratchpad
Process UI. The callers must bind review controls to the active world/version,
enforce one outstanding Process attempt per world and use the departure guard.
The command vocabulary excludes prose, removal, restore, candidates and
bookkeeping. These guarantees serialize one shared adapter; separate adapters
and sync still reconcile independently. Older strict clients or Workers may
refuse the new optional generation envelope field. Live models, live sync,
deployment, browser integration and physical devices were not exercised.
The parent lead owns independent review, integration trials and merge.

### Exact reviewer task

In `/home/supadava/projects/demiurge`, read `AGENTS.md`, run `atelier status`
and `atelier review worldcrafter-t6ke`, and switch to `worldcrafter-t6ke`.
Read the full `worldcrafter-ygt7` mission and `decisions.md`, especially section
2, and `docs/rebuild/story-proposals.md`. Independently review the changes
against the item's Done when. Check dependency ordering across model steps,
strict persisted-record validation, generation lifecycle and legacy envelope
compatibility, field and endpoint baselines under the existing writer queue,
atomic outcome/story persistence, late Stop/decline races and isolation from
ordinary resume/replay. Use simulated providers only. Run
`NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app`. Record findings
and the verdict through Atelier, and return the review commit and blockers.
Do not implement, delegate, start servers or watches, build, contact live
services, merge or push. The lead handles integration trials and merge.
