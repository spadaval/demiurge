---
schema: atelier.review
schema_version: 3
round: 2
commit: 2dad20ee86b6755f8013c6bd5b7149de11c44708
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A33968572-953e-4219-be89-e027c1641303
model: null
verdict: approve
created_at: 2026-12-20T14:52:30.781Z
---

## Summary

Reviewed round 2 of `worldcrafter-z98y` (`master...2dad20ee86b6755f8013c6bd5b7149de11c44708`, with round 2 fixes in `25a5157b11c630bb3cf6d11cdaf06a9fd010e125`) against the Goal, Done-when checklist, Scope, and round 1 findings (`1-sw9j.1` and `1-sw9j.2`).

Read `25a5157b11c630bb3cf6d11cdaf06a9fd010e125` in full alongside the complete current `articles.ts`, `article-create.tsx`, `article.tsx`, `wiki-model.ts`, `wiki-tree.tsx`, and the `master...2dad20ee86b6` diffs for `folder-page.tsx`, `world-home-page.tsx`, `inspector.tsx`, `page-field.ts`, `services.ts`, `shell.tsx`, `sidebar.ts`, `styles.css`, `PRODUCT.md`, `DESIGN.md`, and the updated app test suites. Also checked `bible.ts` and `trash.ts` to confirm `bible.state.story` holds the active story projection so `refExists(state.story, saved)` reflects Trash removals, and traced `pendingPageFields` across checkout, world departure, and unload guards.

Ran `atelier check`, `git diff --check master...2dad20ee86b6755f8013c6bd5b7149de11c44708`, and `bun run check` in `app` (`tsc --noEmit`, Biome across 371 files, and 2,502/2,502 tests across 129 files passing).

Did not re-run live Chromium geometry, physical phone touch checks, IndexedDB scheduling, or live sync (same limits noted in the report).

Both round 1 fix-now findings are resolved cleanly, and the additional round 2 fixes (guarding `change(null)` in `wiki-tree.tsx`, keeping creation triggers focusable via `aria-disabled` during writes, and laying out sidebar actions and kind choices in a grid) hold up without regressions. No new findings.

## Finding 1: Important: Parked saved-article state hijacks subsequent creation requests and deadlocks if that article is removed
Recommendation: fix now
Was: 1-sw9j.1
Response: fixed in 25a5157b11c630bb3cf6d11cdaf06a9fd010e125
Now: fixed

Verified in `app/src/app/articles.ts` and `app/src/app/article.app.test.tsx`: failed-read retry matching is now tracked in a dedicated `retry` request separate from `creation.saved`, so clean departures and different kind/destination requests create new records while only an identical retry after a failed read reopens the saved identity. Normal navigation to the saved article and removal (on refresh or reopen) clear both `saved` and `retry`.

## Finding 2: Important: Navigating away during Open saved article reports a false unavailable-article error
Recommendation: fix now
Was: 1-sw9j.2
Response: fixed in 25a5157b11c630bb3cf6d11cdaf06a9fd010e125
Now: fixed

Verified in `app/src/app/articles.ts` (`refreshSaved`) and `app/src/app/article.app.test.tsx`: navigating away during a successful retry refresh now leaves `problem: null` and keeps `saved` offered (unless the writer navigated directly to that article), while genuinely missing or trashed records clear `saved` and report unavailability.
