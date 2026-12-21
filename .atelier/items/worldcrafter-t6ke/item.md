---
schema: atelier.item
schema_version: 3
id: worldcrafter-t6ke
title: Stage linked story edits and apply the reviewed set once
status: in_review
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-a8dl
implementers:
- thread:delegated-task:command%3Amcp%3Ad4546895-dfb1-4263-9a29-95a297abd816%3Adelegate-task%3A906ea3a5-31e5-4738-9e3e-3924746fc45f
- thread:delegated-task:command%3Amcp%3A440bbef3-2d40-4ec2-84b6-d589c297c712%3Adelegate-task%3A9b8a59d2-b7df-42c2-bc34-39f4c1ef5ad5
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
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

Shared proposal validation, persistence, agent integration and story transaction,
including sync record bounds and backward-compatible identity markers. Tests
cover unchanged session readers and ordinary backups. Keep the review UI, new
sources and bookkeeping separate.

## Report

A staged set remains inert until one complete, consistent recording passes
validation and the writer accepts it. Round 2 fixes all three round 1 blockers,
both deferred findings, and the lead's compatibility, size and transcript probes.

- Snapshot prose stays only in memory during collection. The service opens
  only active owned scene/article documents when offered queries need prose.
  Trash, loose documents and the reserved Scratchpad ID are excluded, including
  an unmarked historical collision. Durable `documents` must be empty. Queries
  retain their original snapshot semantics; isolated replay uses saved answers.
- Every collection write fits the sync record byte budget. Initial oversize
  attempts write nothing; subsequent overflow saves a bounded failed recording
  with a clear error. Pending publication reserves the applied outcome.
  Acceptance checks its actual size again before any story write and leaves an
  oversized review pending and declinable. Repeated requests, multibyte text
  and long durable keys are covered.
- Removed `StoredStoryRecord.generation` and restored the original strict world
  schema. Creation/deletion identity tokens use separate generic inert agent
  records, atomically alongside story changes. Edits retain tokens, legacy
  records retain absence across edits, and fixed-clock recreation changes
  identity. Pristine starter records get no marker. No outer format, database,
  live session schema, live tool policy or UI change is needed.
- Semantic guards now include scene titles, knowledge actor/how and nested
  subjects, and version events/authors. Filing guards cover explicit and
  implicit destinations when commands actually file articles. Unrelated
  existing filing, notes and folder renames survive. Walking existing links
  adds no fake command dependencies, so dangling-folder repairs remain possible.
- Completed saved recordings require valid intermediate finish reasons, one
  answer per call, correct queued acknowledgements/query answer identities,
  the actual offered tool schemas, consistent request history, at most 256
  total calls and exactly one final tool-free stop. Partial or tampered records
  cannot be accepted or replayed into a live run. Existing v1 session and step
  readers continue to skip inert kinds.
- Updated `docs/rebuild/story-proposals.md`. Existing no-write assertions for
  invalid live sessions/topics now compare against their original agent-record
  baseline, which can include inert identity markers.

### Round 3 sync correction

I took over after the second review because ordinary actor creation broke
sync for IDs the Worker accepts. An 80-character Unicode ID produced a
726-character story key. The marker encoded that key again, reaching 1,225
characters and blocking the entire push. The same problem blocked pushes containing an ASCII
story key at the 1,024-character limit or a key containing punctuation.

The store now hashes the full record ID with the existing sync helper only
when its encoded marker would overflow. It verifies each marker against its
full ID on read. The planner checks the actual story key. Both storage
adapters refuse a stale proposal after a same-ID recreation at a fixed clock.
The in-process Worker accepted all four cases including a short-ID control.
A proposal staged in memory, accepted on IndexedDB and synced back kept
both actors, two 54-character markers and the applied outcome on both sides.

### Round 4 knowledge references

I reproduced both parts of 3-my7w.1 and the same stale-answer problem when
editing a fact. A character's belief could point at a candidate answer that
the planner looked up as a standalone record. A fact could point at the same
answer and ignore a change to it. Renaming either event that bounds a belief
also left a stale proposal acceptable.

The planner now resolves those existing links through the owning question,
checks the referenced answer and its selection and rejection status, and
follows both event links. Direct proposal commands still cannot create links
to candidates. A local trial ran 24 cases per adapter, including a belief
linked through a fact and a belief linked directly to an answer. After
restoring each saved world to a fresh adapter, changes to the referenced
answer, its question or either event blocked acceptance and allowed decline.
Edits to another answer, a same-ID answer in another question, or an
unrelated event still allowed acceptance.

### Checks

`NODE_OPTIONS=--max-old-space-size=4096 bun run check` passed on the final
code: TypeScript, Biome (384 files), and 2,723 tests across 134 files with zero
failures. The proposal suite now contains 148 tests.

Disposable integration probes passed 120 dependency permutations per adapter,
all endpoint/privacy/tamper probes, and seven size cases. No observed proposal
write exceeded 1,900,000 bytes. The 340,000-character notes boundary is refused
before pending publication; the 290,000-character case applies within the limit.
A near-limit multibyte case applied at 1,895,872 bytes. Staging an actor against
four 500 KB documents saved a 5,841-byte pending proposal and zero copied
documents. Previous strict JSON, Git and sync readers accepted ordinary,
pending and applied worlds with zero or four large documents. In-process
Worker sync rejected no records, and the receiving adapter loaded the matching
proposal state. All models and services in these probes are simulated.

`atelier check`, `atelier check --staged` and `git diff --check` passed.
Components are disabled in the base policy; `atelier affected` selects the
app check. Only the intended proposal/store code, compatibility corrections,
regressions, contract documentation and item Report are staged. No probe code
or machine-local paths are part of the change.

### Remaining limits

This is the shared service, without review controls or Scratchpad Process UI.
Callers must bind controls to the active world/version, enforce one outstanding
Process attempt per world and use the departure guard. The command vocabulary
excludes prose, removal, restore, candidates and bookkeeping. Atomicity covers
one shared adapter; sync reconciles independent records. Identity protection
assumes current story-store writes and cannot make an older writer rotate an
inert marker it does not understand. Saved source text and actual query answers
still travel with world exports; the full manuscript snapshot does not.
A failed overflow record retains the last bounded request/response history,
not the oversized packet. Live providers, live sync, browser integration,
deployment and physical devices were not exercised. The lead owns independent
review and landing.

### Exact reviewer task

In the Demiurge checkout, read `AGENTS.md`, run `atelier status`
and `atelier review worldcrafter-t6ke`, and switch to `worldcrafter-t6ke`.
Read the item, reviews `1-w332`, `2-b8n6` and `3-my7w`, the `worldcrafter-ygt7` mission and
`decisions.md` section 2, and `docs/rebuild/story-proposals.md`. Independently
review the full change against every Done when. Check round 4 against
3-my7w.1, including links through facts, unrelated candidate edits, and
both event bounds. Check the round 3 key correction across ordinary story
writes, staged changes and stale identities.
Check in-memory prose isolation, exclusion of Trash/loose/reserved Scratchpad
documents, snapshot query semantics and recorded-answer replay; UTF-8 record
and key bounds during collection, projected outcome and acceptance, and safe
decline after size refusal; unchanged strict old envelopes, legacy marker
absence, fixed-clock recreation, pristine starters and old JSON/Git/sync
readers; semantic knowledge/version/scene endpoints, explicit and implicit
filing, unrelated edits and dangling-folder repairs; and full saved transcript
validation, interruption, atomic outcomes, double acceptance and live-runner
isolation. Use simulated providers only. Run
`NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app`. Record findings
and the verdict through Atelier and return the review commit and blockers.
Do not implement, delegate, start servers or watches, build, contact live
services, merge or push. The lead handles integration trials and landing.

### Responses

- 1-w332.1: fixed in d3423004d1f187c9be9feb626bfaf61d98095862
- 1-w332.2: fixed in d3423004d1f187c9be9feb626bfaf61d98095862
- 1-w332.3: fixed in d3423004d1f187c9be9feb626bfaf61d98095862
