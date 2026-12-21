---
schema: atelier.review
schema_version: 3
round: 3
commit: ca51670bc078ebf460da4f255ee84f80214ae4c6
reviewers:
- thread:delegated-task:command%3Amcp%3A628e6bde-8259-4035-b478-fb46cba7805c%3Adelegate-task%3A758699c1-87fa-40b1-9f0f-c73cd211266e
model: null
verdict: approve
created_at: 2026-12-21T20:45:28.886Z
---

## Summary

Reviewed the round-2 -> round-3 changes (`452dfae5..ca51670b`) and the full `master...ca51670bc078ebf460da4f255ee84f80214ae4c6` diff across `app/src/workspace/writing.ts`, `app/src/workspace/workspace.ts`, `app/src/app/world-home-page.tsx`, `app/src/app/article-drafts.ts`, `app/src/app/bible.ts`, `app/src/app/hooks.tsx`, `app/src/app/services.ts`, `app/src/app/styles.css`, `docs/rebuild/workspace-writing.md`, `PRODUCT.md`, `DESIGN.md`, and both test suites, alongside `saved-view.ts`, `projection.ts`, and `document-session.ts`.

Verified locally:
- `git diff --check master...ca51670bc078ebf460da4f255ee84f80214ae4c6` and `atelier check` pass cleanly; no private paths, `any`, or lint/type suppressions in the diff.
- `NODE_OPTIONS=--max-old-space-size=4096 ./node_modules/.bin/tsc --noEmit` and `./node_modules/.bin/biome check` (441 files) pass cleanly.
- `bun test src/workspace/writing.test.ts src/app/world-home.app.test.tsx src/app/article.app.test.tsx src/app/work-guards.app.test.tsx`: 235/235 tests pass (2,427 assertions), including the 1,000-scene / 1,001,000-word scale test (230.1 ms initial, 14.6 ms for 20 edits, 10.4 ms for 6 scheduled autosaves across single and split panes, 0 full reads, 5,994 unchanged projections reused, equal timestamps).
- Verified both round-2 `fix now` findings (`2-vw03.3`, `2-vw03.4`) are fixed with permanent regression coverage and updated contract/product/design notes.
- Did not rerun the entire 160-file test suite or a real Chromium visual/width pass (the Report records the full 4,024-test run and leaves Chromium width reruns to the mission lead).

Both carried findings are resolved and every Done when condition holds.

## Finding 1: Important: `documentSaved` awaits `currentVersion` before invalidating an in-flight read, letting a stale read or `closeTab` publish an older body
Recommendation: fix now
Was: 2-vw03.3
Response: fixed in 2241f4f27cd54d12afe8c25e6f1ae9a07bb6d187
Now: fixed

Verified in `app/src/workspace/writing.ts:68, 128-129, 157-159, 272-340`: `documentSaved` checks `!saved || pending || !page || ...` and invokes `refresh()` (synchronously incrementing `epoch` and clearing `saved`) before awaiting `currentVersion()`. Incremental saves synchronously mark `verifying.add(document.id)` and issue a per-document ticket (`savedTickets`) before the async version check, withholding the superseded saved projection (`projection: null`, `incomplete: true`) if the session closes while validation is pending while keeping open editors and other documents live. Per-document tickets and `lifetime !== epoch` reject out-of-order saves, stale version failures, refresh, removal, and suspension. Covered by 16 new permanent tests in `app/src/workspace/writing.test.ts:1006-1227` (memory and fake IndexedDB).

## Finding 2: Important: `Retry saves` stays permanently visible on World home after a failed retry recovers in the background
Recommendation: fix now
Was: 2-vw03.4
Response: fixed in 2241f4f27cd54d12afe8c25e6f1ae9a07bb6d187
Now: fixed

Verified in `app/src/app/world-home-page.tsx:458-476, 567-580`: `ManuscriptTotal` tracks `retryOffered` via `useLayoutEffect`, keeping `Retry saves` mounted through failures, busy runs, non-ready states, and in-progress session saves, and retiring it once `busy === null && state.kind === "ready" && state.status !== "failed"` with no session in `"saving"`, transferring focus to `Refresh` before unmount only when focus remains on `Retry saves`. Covered by 6 new permanent tests in `app/src/app/world-home.app.test.tsx:1144-1294` across automatic retry, pane save with an unrelated unsaved draft, and confirmation-read recovery with both focus-retained and focus-moved cases.
