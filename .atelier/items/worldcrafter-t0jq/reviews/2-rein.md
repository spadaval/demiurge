---
schema: atelier.review
schema_version: 3
round: 2
commit: 229e5c981e66b0e3ff65d22c691bab002c23a8c0
reviewers:
- thread:delegated-task:command%3Amcp%3Adb11e3b9-bd83-4f03-bf8e-062cea705b56%3Adelegate-task%3A96678225-9297-46ac-b03a-041b55c2075b
model: null
verdict: approve
created_at: 2026-12-21T06:05:33.719Z
---

## Summary

Reviewed commit `229e5c981e66b0e3ff65d22c691bab002c23a8c0` against `master`, round-1 review `1-jku7`, mission `worldcrafter-ygt7` (`mission.md` and `decisions.md` section 2), `docs/rebuild/story-proposals.md`, `PRODUCT.md`, and `DESIGN.md`.

### What was checked and how

- **Static inspection:** Read the full diff against `master` and the round-2 delta (`ab58c6ae7fa14879c6f094697bf6ad2ee6a5e5eb..229e5c981e66b0e3ff65d22c691bab002c23a8c0`) across `app/src/agent/proposals.ts`, `app/src/story/store.ts`, `app/src/app/story-reviews.ts`, `app/src/app/story-review.tsx`, `app/src/app/story-review.css`, `app/src/app/scratchpad.tsx`, `app/src/app/world-home-page.tsx`, `app/src/app/services.ts`, `app/src/app/hooks.tsx`, `app/src/app/story-review-fixtures.ts`, both test suites, and doc updates (`PRODUCT.md`, `DESIGN.md`, `docs/rebuild/story-proposals.md`). Confirmed Scratchpad keeps `<SavedStoryReviews />` inside `.sheet-head.inspector-head` (column 2 of `.sheet`), World home uses block layout inside `.home`, Process (`worldcrafter-cpz8`) and ordinary discussion tool policy are untouched, and `story-review-fixtures.ts` is imported only by tests.
- **Full app verification:** Ran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/` — `tsc --noEmit`, `biome check` (392 files), and `bun test` (2,919 pass, 0 fail across 137 files) all passed. Also ran `atelier check` (clean).
- **Independent reproductions:** Ran standalone Bun probes against both memory and fake-IndexedDB adapters:
  - Verified queued valid Ada-to-Bea replacement with identical proposal ID, `createdAt`, and `updatedAt` refuses both `accept` and `decline` even when a caller mutates `state.get().proposal` in place before deciding; verified reopening loads and decides Bea; verified retrying Ada against an already-applied Bea record with matching ID and clocks refuses instead of returning Bea idempotently.
  - Verified mixed JSON world imports (valid v1 sibling alongside v2 unknown version, tampered `review`, non-empty `documents`, and extra field) keep the valid sibling listed and acceptable while all four invalid entries remain inert diagnostics refused by `createProposalDecisions`.
  - Verified IndexedDB Git checkout (`Repository.checkout`) refuses stale `accept` and `decline` handles from the old version even when the same proposal ID exists on the checked-out branch, while a freshly opened capability on the checked-out branch succeeds.
  - Verified server-rendered `StoryReviewContents` for text-only `updateFact` referencing two distinct `openQuestion` candidates sharing candidate ID `c1`, changed `about` on `updateFact` (shown in Before/After without duplication in `review-related`), and `updateMembership` with `since`/`until` event labels (`Harbor Fire`, `Truce Day`) and unchanged `member`/`group` in `review-related`.
  - Verified `decide()` waits for both its own inventory refresh and an overtaking concurrent `refresh()` before releasing `work.operations`, and settles peer panes showing the exact same proposal copy (including clearing an earlier peer failure alert and handling concurrent same-choice accepts cleanly) without retargeting an older copy or stealing focus.
  - Verified `open()` during `active() === false`, mid-flight `active()` flip, and clicks when `!valid()` settle cleanly to the expired reopen message with `busy: null` and proper guard lifetimes.
- **Limits:** Independent checks used Bun, happy-dom, fake IndexedDB, static CSS review (`@media (max-width: 860px), (pointer: coarse)` and `@container pane (max-width: 380px)`), and SSR markup. Physical browser rendering, touch devices, live models, builds, service workers, and cross-device sync were not exercised here.

## Finding 1: Important: Review presentation omits fact relationships on text-only updates and displays raw IDs for events, questions, and candidate refs
Recommendation: fix now
Was: 1-jku7.1
Response: fixed in ab58c6ae7fa14879c6f094697bf6ad2ee6a5e5eb
Now: fixed
Verified in `app/src/app/story-review.tsx` and by independent SSR reproduction: `recordName()` now includes `label` and `question`, `Value` resolves `candidate` references within their owning `openQuestion` (including distinct questions sharing a candidate ID), unchanged `about` subjects remain visible in `.review-related` for text-only `updateFact`, and changed relationships render in Before/After without duplication.

## Finding 2: Important: Opening during departure flush or invalidation mid-decision wedges review state and drops clicks
Recommendation: fix now
Was: 1-jku7.2
Response: fixed in ab58c6ae7fa14879c6f094697bf6ad2ee6a5e5eb
Now: fixed
Verified in `app/src/app/story-reviews.ts` and by independent lifecycle probes: `open()` during `!currentScope()` expires cleanly with `busy: null` while keeping `work.open` held until closed; mid-flight `!currentScope()` and clicks while `!valid()` clear `busy` and display the reopen alert; `invalidate()` expires and retires mounted controls so stale action buttons disappear.

## Finding 3: Important: Decision promises resolve before releasing the operation guard or refreshing inventory
Recommendation: fix now
Was: 1-jku7.3
Response: fixed in ab58c6ae7fa14879c6f094697bf6ad2ee6a5e5eb
Now: fixed
Verified in `app/src/app/story-reviews.ts` and `app/src/app/story-review.tsx`: `decide()` now awaits the decision, peer settlement, `refresh()` (chaining onto any overtaking `latestRead`), and `finally { releaseOperation(); }` inside its returned `ResultAsync`, and `ReviewControls` focuses the outcome from a post-commit `useEffect([state.message])`.
