---
schema: atelier.item
schema_version: 3
id: worldcrafter-70wn
title: Protect pending edits and generation when switching versions
status: in_review
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aad337868-1751-4b86-8282-300e2404479d%3Adelegate-task%3Ae4d0d738-143c-4337-85b4-27dd2df018dc
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:21:21.339Z
---

## Goal

A version switch reloads the workspace. At 9564156, preventSwitch in app/src/app/history-control.tsx checks active streams, unsent messages and page drafts, but misses an edited next request, saving bible or topic edits and request assembly. The departure guard in services.ts covers those cases. The modal and post-flush version comparison protect committed changes but cannot see an unsaved request.

## Done when

- [x] Hold each operation open in app tests and check that Versions refuses checkout before and after flushing. Include removal and restore, pending discussion requests and generation before streaming starts.
- [x] After completion or explicit discard, allow checkout with the existing version check. Keep automatic checkpoints and readers covered.
- [x] Give the review service a shared way to block both Versions and world departure. Exercise it with a held review operation before and during flush. worldcrafter-t0jq supplies the live registration and integration tests.
- [x] Use the shared in-flight checks in automatic checkpoint eligibility before and after asynchronous reads. Hold generation assembly, bible, discussion, Trash and simulated proposal writes open. Verify one timer resumes after work settles. An idle saved proposal alone must not stop checkpoints.
- [x] Run `bun run check` in app.

## Scope

Share the relevant checks across temporary departure and version switching. Keep checkout tickets and history formats unchanged.


## Report

Versions and world departure now refuse the same pending work before and after
flush. `work-guards.ts` shares generation assembly, Bible and discussion edits,
scene creation, Trash removal and restore, edited next requests, unfinished
fields and unsent drafts. Trash uses its existing full-operation removing and
restoring sets, including the initial read. Field guards retain the field name
and explain a held save rather than replacing that useful destination with a
generic edit warning. The pinned version comparison and world-bound checkout
ticket remain unchanged.

Generation's request preview assembly now counts as busy until every assembly
settles, including errors and superseded requests. Start writing on a planned
scene tracks the entire operation through opening its document, including the
interval after the scene/document link commits. Existing reservations, retry,
opening, world isolation and ordinary discussion tool policy are unchanged.

Automatic checkpoints share the in-flight checks. The optional eligibility
callback in `Repository.checkpoint` rechecks after its flush, state and dump
reads, after constructing the tree and immediately before either publication
path. An ineligible automatic attempt uses the existing concurrent-operation
exit and releases the runner. Manual callers retain their checkpoint flush
behavior. The workspace still owns one interval; saved proposals alone never
make it ineligible, and readers never start a timer.

The session-level API for worldcrafter-t0jq is `services.reviewWork`:

- `open.hold()` returns an idempotent release function. Hold it while review
  controls are attached; close can detach controls and release without a
  decision. Overlapping panes and registrations remain counted.
- `operations.track(ResultAsync)` or `operations.hold()` protects the entire
  stage, accept or decline operation, from before the first asynchronous read
  until settlement on every exit. Closing a review does not release unrelated
  operations. Both departure paths inspect these registrations, and automatic
  checkpoints inspect the operations.
- This item provides the registration contract and tests. worldcrafter-t0jq
  must connect live controls, invalidate callbacks on close, and revalidate
  the active world's current version and stored proposal inside acceptance.
  Durable proposals do not register themselves.

Validation:

- `NODE_OPTIONS=--max-old-space-size=4096 bun run check` passed on the final
  code: TypeScript, Biome (386 files), and 2,844 tests across 135 files.
- The targeted guard, World home and scene-prose run passed all 144 tests.
  The new guard file has 121 cases. Real operations run on memory and
  fake-indexeddb; mounted Versions and automatic checkpoint trials use the
  real IndexedDB revision store.
- Held reads exercise Bible and discussion renames, removal and restore,
  New scene, Start writing, generation before streaming, request assembly,
  and a staged proposal registered as pending work. Checkout is refused
  before and during flush, then allows a handoff or requires the existing
  refresh when saved work changed. Edited requests survive refusal until
  explicit discard.
- Automatic trials start each operation before the tick, at the outer state
  read, inner flush, inner state read, dump and Git object read. No checkpoint
  publishes while held; the same single timer publishes after settlement.
  A valid saved pending proposal permits departure and checkpoints. Reader,
  overlapping hold, idempotent release, failed operation and world isolation
  cases also pass.
- `atelier check`, `atelier check --staged` and staged whitespace checks pass.
  PRODUCT.md and DESIGN.md describe the shared protection and review contract.

Limits: model responses are simulated and browser tests use happy-dom and
fake-indexeddb. This does not establish live provider, physical browser,
cross-device sync or deployment behavior. Live review registration and its
integration tests belong to worldcrafter-t0jq. Independent review and the
parent's integration trials remain outstanding. No build, manual server,
watch, live-service change, delegation, review, merge or push was performed.

### Stop during request preparation

I took over after the first review to check 1-ix3t.1. On both adapters,
Stop prevented the model call, but switching was allowed while the assembled
request could still be saved. With fake IndexedDB the automatic timer
published once before that save and again afterwards.

The send slot and the count of unfinished requests now have separate
lifetimes. Stop frees the slot for an immediate retry. The pending count
protects the save through completion, including on cancellation. Both
adapters reproduced the early release before the fix. After the fix the
same trial blocked both exits until the save finished. The timer published
once after release. Immediate retry made one model call, and Stop without
retry made none.

In separate simulated trials both guards also caught 16 held operations
across removal, restoration, scene creation and renaming. A mounted Versions
dialog refused checkout in eight cases with an accept or decline registered
manually, including closing the review while the decision was in progress.
The live controls remain with worldcrafter-t0jq.

After the fix, `bun run check` passed TypeScript, Biome and 2,848 tests
across 135 files, including four new Stop and immediate retry cases.
