---
schema: atelier.review
schema_version: 3
round: 2
commit: cd240d0b891a5f7a8b397bb3ee9f1562b8ee29f1
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A954d60f9-ecfc-49c3-8c16-f8361dc2f7d5
model: null
verdict: approve
created_at: 2026-12-20T12:54:04.027Z
---

## Summary

Reviewed round 2 changes (`f7ec5d8...cd240d0b891a5f7a8b397bb3ee9f1562b8ee29f1`) and the full diff (`master...cd240d0b891a5f7a8b397bb3ee9f1562b8ee29f1`) across `home-recents.ts`, `world-home-page.tsx`, `world-home.ts`, `shell.tsx`, `rail.tsx`, `wiki-tree.tsx`, `main.tsx`, `services.ts`, `world-chooser.tsx`, `world-file.ts`, `history-control.tsx`, `history-dialog.tsx`, `styles.css`, `PRODUCT.md`, `DESIGN.md`, and tests, alongside `manuscript.ts`, `bible.ts`, `trash.ts`, `app-update.ts`, and `time/store.ts`.

Verified:
- `cd app && bun run check` passed (`tsc --noEmit`, `biome check` on 362 files, and 2,443 tests across 128 files with 0 failures).
- `git diff --check master...cd240d0b891a5f7a8b397bb3ee9f1562b8ee29f1` and `atelier check` passed.
- Verified Finding `1-vym8.1` is resolved in `382b7ae`: `homeRecents` now accepts `manuscript`'s active `allScenes` map, indexes scenes, articles, and pending first links together in a single ownership map that excludes hidden/trashed/scratchpad/colliding documents, and is covered by both pure unit tests (`home-recents.test.ts`) and a held-refresh app regression (`world-home.app.test.tsx`).
- Verified the additional round 2 fixes: bubbling-phase `onInput`/`onChange` preview promotion (`shell.tsx`, confirmed no descendant calls `stopPropagation()` on input/change), `beforeunload` warning for pending World home drafts (`main.tsx`), `.home-next a.button { text-decoration: none; }` (`styles.css`), empty-pane `.overview-tab .tab-title` truncation (`shell.tsx`), deduplicated bible error alerts across `HomePage`, `Pane`, `StorySection`, and `WikiTree` (only suppressing when mirroring `bible.error`), and updated `PRODUCT.md`/`DESIGN.md`.

Could not verify: live browser rendering/layout at narrow viewports, native browser `beforeunload` dialog behavior, physical mobile devices, live sync, or deployed service workers.

## Finding 1: Important: Pending planned-scene first link misclassified as a loose Draft on World home
Recommendation: fix now
Was: 1-vym8.1
Response: fixed in 382b7ae2411a9aef471303be7641118d01a70d57
Now: fixed

Verified in `app/src/app/home-recents.ts:42-63`, `app/src/app/world-home-page.tsx:44-51`, `app/src/app/home-recents.test.ts:179-199`, and `app/src/app/world-home.app.test.tsx:224-287`. `HomePage` now passes `state.view.allScenes` into `homeRecents`, which lets active scenes claim their committed pending `documentId` while obeying hidden/Trash, Scratchpad, and cross-family collision rules, so `Continue <scene>` and Recent writing link to the scene rather than misclassifying it as a loose Draft while `bible.refresh()` is pending.

## Finding 2: Useful: Timeline-only manuscript error hides Wiki and Recent writing with a loading caption
Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in e45b21e and verified in round 3. A timeline failure leaves Continue, recent writing and the Wiki available through a pending first save.

In `app/src/app/world-home-page.tsx:43-46`, `recent` now requires `state.kind === "ready"` in addition to `story && readProblem === null`. If `timeline.load()` fails while `bible.refresh()` succeeds (`readProblem === null`, `manuscript.state.kind === "error"`), `recent` becomes `null`: World home hides both Recent writing and From the Wiki and renders `"Recent writing is unavailable while the world is being read."` / `"Wiki entries are unavailable while the world is being read."` even though the bible read succeeded and reading is no longer in progress. The page does still surface the manuscript error alert with a `Try again` button, and a timeline-only failure while `storyRecords` succeeds is rare, so this does not block merge.
