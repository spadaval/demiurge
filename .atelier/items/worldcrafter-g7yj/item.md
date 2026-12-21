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

Saved review decisions now reload and revalidate after reconnect instead of
replaying a prepared batch. At master `3d7d31c`, all three supplied disposable
probes reproduced the gap through connected memory and simulated IndexedDB:
closed Accept/Decline still committed, same-ID Bea was overwritten by Ada, and
a live-state check was not rerun after reopen. All three probes now refuse the
stale write while retaining the valid-review recovery path.

`StorageAdapter.guardedWrite` lets connected storage retry the whole local
read/check/write attempt once. `transactStory` keeps its original writer queue
held across both attempts and passes preparation the current attempt's adapter.
All proposal transaction callbacks use that adapter. Saved decisions reread the
exact proposal, active version, canonical targets and identities. The existing
synchronous `beforeCommit` hook checks live editor/lifetime state after
asynchronous write preparation on each attempt. Ordinary batches, collection
writes and document saves retain their existing reconnect policy.

The app's `watchStoryWrites` wrapper preserves the recovery capability and
refreshes the visible Bible after attempted story batches settle, even if the
first batch committed and recovery later refuses the callback. A matching
saved terminal proposal reconciles a lost acknowledgement without another
batch. Closing controls never rolls back a real commit. The saved inventory
still refreshes before the review operation guard releases. The error and
manual retry controls remain available after a second failure.

Validation:

- `bun test src/app/story-reviews.test.ts src/app/story-reviews-reconnect.test.ts src/app/story-review.app.test.tsx src/app/bible.test.ts src/story/store-reconnect.test.ts src/workspace/connected-storage.test.ts src/workspace/document-session.test.ts`: 154 passed, zero failed.
- `export TMPDIR="$HOME/.cache/demiurge-ncx2.Nc6vGpIY"` and `export NODE_OPTIONS=--max-old-space-size=4096`, then `bun run check` in `app`: typecheck and Biome passed; 3,220 tests passed across 145 files, zero failed. The run printed React `act(...)` warnings; cleanup is already tracked by `worldcrafter-d93c`.
- New regressions exercise connected storage through the actual watched Bible adapter in memory and simulated IndexedDB. They cover valid retry, close, scope, stored version, invalidation, suspension, identical-clock same-ID replacement, changed targets, the stable queue, second failure, deliberate retry, reader refusal, refresh and ordinary saves. Lost-acknowledgement tests commit the real atomic batch before returning failure, verify the durable outcome during paused reopen, and assert no second decision batch, no duplicate effect and preservation of a newer edit.
- The conditional hook tests introduce an unfinished source edit during the reopened attempt's final asynchronous preparation. Both story-changing and companion-only writes refuse before a second batch. No Bookkeeping behavior is implemented here.
- `atelier check` and `git diff --check` passed.

Limits: these guarantees cover the local writer queue, memory storage and
fake-indexeddb. They do not establish cross-tab/device atomicity, real browser
or physical-device behavior, live providers or deployed services. A future
Bookkeeping producer must reserve effect IDs before queuing, use the supplied
attempt adapter, revalidate its immutable plan and live editor state, and
recognize its own durable outcome or refuse an ambiguous collision. Matching
values alone do not establish who wrote a record. This contract is documented
in `docs/rebuild/story-proposals.md`.

Next reviewer task: independently review `worldcrafter-g7yj` with Agent Factory,
starting with `atelier review worldcrafter-g7yj`. Check the actual watched
connected path, queue ownership, both uncertain outcomes, lifetime/version and
exact-proposal checks, reader refusal, visible refresh/retry behavior and the
conditional hook needed by `worldcrafter-kd6e`. The parent owns integration
trials and arranging that review. No delegation, independent review, merge,
push, build, server, deployment or live-service operation was performed here.
