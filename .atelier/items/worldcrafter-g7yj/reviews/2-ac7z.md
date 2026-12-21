---
schema: atelier.review
schema_version: 3
round: 2
commit: a2dc60d7f8947d0b4cd710fd62fafc482a990278
reviewers:
- thread:delegated-task:command%3Amcp%3A1c1e364e-b63b-448b-bef2-7d8761273f65%3Adelegate-task%3A96e809c9-6cd0-4373-b0cd-95955c29a50e
model: null
verdict: approve
created_at: 2026-12-21T11:47:36.672Z
---

## Summary

Reviewed `master...a2dc60d7f8947d0b4cd710fd62fafc482a990278` (with focus on the round-2 fix commit `dcad94c9d730109deb4bc2f011859d3fd9763002` and surrounding callers in `app/src/agent/proposals.ts`, `app/src/agent/proposal-plan.ts`, `app/src/app/bible.ts`, `app/src/app/story-reviews.ts`, `app/src/app/services.ts`, `app/src/story/store.ts`, `app/src/storage/queue.ts`, `app/src/storage/types.ts`, `app/src/workspace/connected-storage.ts`, `app/src/workspace/connection.ts`, and `docs/rebuild/story-proposals.md`).

Checks run:
- `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit && bunx biome check` (passed; 410 files checked)
- `bun test src/agent/proposals-reconnect.test.ts src/agent/proposals.test.ts src/app/story-reviews-reconnect.test.ts src/app/story-reviews.test.ts src/app/story-review.app.test.tsx src/app/bible.test.ts src/story/store-reconnect.test.ts src/story/store.test.ts src/workspace/connected-storage.test.ts src/workspace/document-session.test.ts src/app/scratchpad-process.test.ts` (471 passed, 0 failed across 11 files, including all 116 new staging reconnect cases and the two-failure Bible outage regressions over both memory and fake-indexeddb)
- `atelier check` and `git diff --check master...a2dc60d7f8947d0b4cd710fd62fafc482a990278` (passed)
- Audited all `StorageAdapter` references across `app/src/` to confirm no production wrapper drops `guardedWrite`
- Disposable `bun -e` adversarial probes covering:
  1. Exclusive start lost ack + invalid/unsupported proposal added during reopen (refused, 0 model requests)
  2. Start failure before `initial` is pinned (during `loadStoryIdentities`), cleanly preparing from the reopened story
  3. Start lost ack + extra record sharing `sessionId` added during reopen (refused as run ID in use, 0 model requests)
  4. Pending publication lost ack + Stop during reopen + second storage outage (returns error without overwriting the durably committed `pending` review)
  5. IndexedDB two-failure outage where storage recovers immediately and deliberate retry runs without waiting on `bible.error` (reconciles once, updates `bible.state`, clears `bible.error`)
  6. Unrelated guarded write (declining a sibling proposal with no story writes) after a failed Bible refresh during outage (triggers refresh, updates `bible.state`, clears `bible.error`)

What I did not check: the full 146-file `bun test` suite (checked 11 directly affected files / 471 tests; author verified the full suite), real-browser / physical-device IndexedDB, live providers, or cross-tab sync (outside this item's stated scope).

Both round-1 findings are cleanly resolved at their invariants, and the saved-decision guards, stable writer queue across reconnect, `beforeCommit` contract for `worldcrafter-kd6e`, ordinary reconnect policy for unguarded writes, and documentation all hold.

## Finding 1: Important: Proposal staging callers of `transactStory` fail and strand exclusive runs on a lost acknowledgement
Recommendation: fix now
Was: 1-3bm7.1
Response: fixed in dcad94c9d730109deb4bc2f011859d3fd9763002
Now: fixed

Verified in `app/src/agent/proposals.ts` (`started` and `persist`), `app/src/agent/proposals-reconnect.test.ts` (116 matrix cases across memory and fake-indexeddb), and independent probes: initial run identity, proposal, story identities, and active prose snapshot are pinned once prepared; exact committed initial records reconcile without duplicating batches while still enforcing exclusive blockers (including unsupported records) and same-session/key collisions; every subsequent transition pins exact `predecessor` and `successor`, reconciles committed successors without another batch, refuses changed records even with identical ID and clock, keeps provider calls outside preparation, and preserves Stop/Pause semantics before vs. after durable publication.

## Finding 2: Important: Deliberate retry that reconciles an applied decision after a two-failure outage leaves the visible Bible stale
Recommendation: fix now
Was: 1-3bm7.2
Response: fixed in dcad94c9d730109deb4bc2f011859d3fd9763002
Now: fixed

Verified in `app/src/app/bible.ts` (`createBible` passes `() => error.get() !== null` as `refreshNeeded` to `watchStoryWrites`), `app/src/app/story-reviews-reconnect.test.ts` (two-failure outage + deliberate reconciliation regressions over memory and fake-indexeddb), and independent probes: a settled guarded attempt that reconciles an earlier commit without issuing another batch still retries a previously failed Bible read, refreshing `bible.state` and clearing `bible.error`.
