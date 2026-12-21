---
schema: atelier.review
schema_version: 3
round: 2
commit: 4a2730639f5fb2ebdf9e3401865ec3be6eb323c8
reviewers:
- thread:delegated-task:command%3Amcp%3A20625d2c-7c50-4074-a57e-8773ab092fde%3Adelegate-task%3A656822bc-dd2b-482b-b0a3-8ede11e80e6f
model: null
verdict: approve
created_at: 2026-12-21T02:59:19.713Z
---

## Summary

Checked the follow-up commit (`cb860afe4ab732cd6545df52ca99c81a34ea9c88`), the full diff (`master...4a2730639f5fb2ebdf9e3401865ec3be6eb323c8`), and surrounding code in `app/src/app/trash.ts`, `app/src/app/trash-page.tsx`, `app/src/app/bible.ts`, `app/src/app/services.ts`, `app/src/app/article-drafts.ts`, `app/src/app/title-drafts.ts`, `app/src/story/store.ts`, `app/src/story/trash.ts`, and `app/src/storage/queue.ts`. Ran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/` (`tsc --noEmit`, `biome check` over 380 files, and 2,565 tests across 132 files all passed; note `tsc` hit Node's default 1.5 GB heap limit without `NODE_OPTIONS` in this environment). Could not verify physical phones, live sync servers, deployed service workers, or rendered Chromium visuals directly.

Both round 1 fix-now findings and the deferred Escape finding are cleanly addressed with regression tests, and no new issues were found.

## Finding 1: Important: Post-removal hold locks an item permanently if refresh fails and restore arrives outside trash.restore
Recommendation: fix now
Was: 1-ey5m.1
Response: fixed in cb860afe4ab732cd6545df52ca99c81a34ea9c88
Now: fixed

`hold().committed()` in `app/src/app/trash.ts` now distinguishes the pre-commit reading from subsequent `bible.state` updates serialized on `bible.storage` through `story/store.ts`. A later `ready` reading without the target in Trash releases both views and suspended editors and clears any matching removal notice even if the views never observed the marker; `MoveToTrash` also resets once the notice clears. Covered by the regression test in `app/src/app/trash.app.test.tsx`.

## Finding 2: Important: Refusal blocker actions give no feedback or error when saving or discarding a closed article's summary
Recommendation: fix now
Was: 1-ey5m.2
Response: fixed in cb860afe4ab732cd6545df52ca99c81a34ea9c88
Now: fixed

`SummaryBlocker`, `TitleBlocker`, and `PlanBlocker` in `app/src/app/trash-page.tsx` now subscribe to their live stores, show saving state and inline retry failures even when the article sheet is closed, clear once saved or discarded, and return focus to `Try again` without stealing external focus. `TrashConfirm` also stops non-composing `Escape` while removal is pending (addressing deferred finding `1-ey5m.3`). Covered by the updated tests in `app/src/app/trash.app.test.tsx`.
