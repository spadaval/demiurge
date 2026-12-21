---
schema: atelier.item
schema_version: 3
id: worldcrafter-g7yj
title: Recheck saved decisions before retrying a write after reconnect
status: changes_requested
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa35192fb-da70-426b-8bb8-d63f1327c956%3Adelegate-task%3A832f6f26-deb0-40a4-9caa-930de0ef64b2
- thread:delegated-task:command%3Amcp%3A1c1e364e-b63b-448b-bef2-7d8761273f65%3Adelegate-task%3A0383fa39-79be-4659-aa29-0352a0180f7d
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T11:08:07.672Z
---

## Goal

Protect story approvals when storage reopens. A failed batch can retry after the writer has closed the review. A local probe at 3f6b3da closed the review after the first batch failed and before reopen finished. Both Accept and Decline still committed in memory and simulated IndexedDB.

## Ready for review

- [x] Exercise a saved story review through connected storage. Fail the first batch before it writes, hold reopen, close the review, then resume. Both decisions must leave the proposal pending and the story untouched. Repeat with a changed scope and with a still-valid review.
- [x] Keep the same story writer queue across reconnect. Check the review, active version and exact proposal before another write. Cover a changed target, lost acknowledgement after commit, a second failure and a deliberate retry. Never undo a committed change, replay stale writes or duplicate an accepted effect.
- [x] Provide a way to check live editor state immediately before a guarded write, including after reconnect, for worldcrafter-kd6e. Verify operation guards, read-only refusal, visible recovery, refresh and normal document saves. Keep the ordinary reconnect policy for unguarded writes.
- [x] Run `bun run check` in app and document how the story writer handles an uncertain outcome.

## Scope

Story transactions and connected storage, including saved review decisions. No changes to ordinary discussion tool policy, provider calls, model privileges or file formats.

## Report

Saved story approvals now reload and revalidate the exact reviewed proposal,
active stored version, review lifetime and canonical targets after reconnect,
while holding the original story writer queue. `StorageAdapter.guardedWrite`
retries the whole read/check/write attempt once. `transactStory` supplies the
attempt adapter and reruns its synchronous `beforeCommit` check after async
preparation. Ordinary collection writes, batches and document saves retain
their existing reconnect policy. A matching committed decision reconciles
without another batch and preserves later story edits; closing controls
cannot undo a commit. The operation guard includes saved-inventory refresh.

Both round 1 findings hold and are fixed at their shared invariants:

- `1-3bm7.1`: staging now reserves its run identity and pins its initial
  proposal, story identities and active prose snapshot once prepared. Reopen
  retains those originals whether the first batch failed before commit or
  lost its acknowledgement. Exclusive start recognizes only its own exact
  committed record and still refuses other outstanding or unsupported reviews.
  Every later transition pins the last confirmed predecessor and intended
  successor, compares the full stored record, and either writes over that
  exact collecting predecessor or reconciles that exact successor with no
  batch. Changed same-ID records are refused even with identical clocks.
  Request saves, collected answers, pending, failed, cancelled and size-limit
  fallback all use this rule. Providers remain outside retry preparation.
  Stop/Pause before publication ends collection; a signal after durable
  publication leaves the committed review available instead of rewriting it.
- `1-3bm7.2`: the watched Bible adapter now checks whether its last visible
  read failed when a guarded attempt settles. A deliberate retry that only
  reconciles an earlier commit therefore refreshes the Bible and clears its
  error after storage recovers, even without another story write. The outage
  regression fails the read on the reopened attempt and the subsequent Bible
  refresh before permitting the deliberate retry. The memory fixture keeps
  its durable backing store alive across all reopens, just as the IndexedDB
  fixture retains the database across connection closes.

Validation:

- `export TMPDIR="$HOME/.cache/demiurge-ncx2.Nc6vGpIY"` and
  `export NODE_OPTIONS=--max-old-space-size=4096`, then `bun run check` in
  `app`: typecheck and Biome passed; 3,338 tests passed across 146 files,
  zero failed. The run prints the existing React `act(...)` warnings tracked
  by `worldcrafter-d93c`.
- `atelier check`, `atelier check --staged`, `git diff --check` and
  `git diff --cached --check` passed. Reviewed the staged scope: only the two
  production files, two regression files, contract documentation and this report.
- Focused proposal, reconnect and Bible tests: 327 passed, zero failed.
- The new staging matrix runs 116 cases over connected memory and simulated
  IndexedDB. It covers each transition both before commit and after a real
  commit with a lost acknowledgement, exact predecessor/successor replacement
  at the same clock, a same-key record moved to another session, exclusive
  and non-exclusive start, frozen prose and identities after scene recreation,
  queue ownership, Stop/Pause, provider send counts and commit counts. Two additional review regressions cover
  lost acknowledgement, the two-failure outage, deliberate reconciliation,
  visible Bible recovery, inventory and operation-guard settlement.
- Negative control: eight representative new regressions fail against the
  original production files, including staging start, intermediate collecting,
  pending publication and the visible Bible outage. The revised files were
  restored immediately afterward.
- Existing reviewed-decision, live-editor hook, read-only, queue and ordinary
  save regressions remain part of the required full check.

Limits: these checks establish local queue and adapter behavior in memory and
fake-indexeddb. This revision does not establish real-browser, physical-device,
live-provider, deployed-service or cross-tab/device behavior. The lead owns
rerunning integration trials. A future Bookkeeping producer must reserve effect
IDs before queuing, use the supplied attempt adapter, revalidate its immutable
plan and live editor state, and recognize its own durable outcome or refuse an
ambiguous collision. The contract is in `docs/rebuild/story-proposals.md`.

Next reviewer task: use Agent Factory and start with
`atelier review worldcrafter-g7yj` for round 2. Independently check both
`1-3bm7` fixes against their original repros and sibling staging transitions.
Verify exact predecessor/successor identity, the frozen story/prose snapshot,
exclusive blockers, no duplicate sends or commits, Stop/Pause around publication,
and visible Bible recovery after the two-failure outage without another write.
Recheck the existing saved-decision guards, stable queue, ordinary reconnect
policy and `beforeCommit` contract for `worldcrafter-kd6e`. The lead owns arranging
that independent review. No delegation, independent review, merge, push, build,
server, watch, deployment, external-service operation or bypass was performed here.

### Responses

- 1-3bm7.1: fixed in dcad94c9d730109deb4bc2f011859d3fd9763002
- 1-3bm7.2: fixed in dcad94c9d730109deb4bc2f011859d3fd9763002
