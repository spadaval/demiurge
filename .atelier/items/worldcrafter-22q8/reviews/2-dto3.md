---
schema: atelier.review
schema_version: 3
round: 2
commit: 222551a479811236a51e62d6f5da868f61d3dc65
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Aa4e4fc16-3cc2-4dca-b35b-9c5470fc3ce0
model: null
verdict: approve
created_at: 2026-12-20T15:26:11.088Z
---

## Summary

Reviewed the round 2 revision (`11ab3393ea0d97c843639790890c72a1ece30d02`) and full branch diff (`master...222551a479811236a51e62d6f5da868f61d3dc65`, 24 files) against the Goal, Scope, every Done when line, `PRODUCT.md`, `DESIGN.md`, and all five carried findings from round 1 (`1-fylj.1`–`1-fylj.5`). Ran `bun run check` in `app` (`tsc --noEmit`, `biome check` across 374 files, and `bun test`: 2,525 passing tests across 130 files, 0 failures), focused container/route/sidebar/manuscript suites (86 passing tests across 4 files), and `git diff --check` (clean).

Verified all five carried findings are fixed, along with the additional fixes in `11ab3393ea0d97c843639790890c72a1ece30d02`:
- Placement saves preserve newer page titles via explicit `rename` tracking in `app/src/app/manuscript-plan.tsx` and warn without overwriting when both the page and plan form renamed the record.
- Moving the open-plan check into `pendingPageFields` (`app/src/app/page-field.ts`, wired through `services.ts`, `history-control.tsx`, and `main.tsx`) guards world departure, version checkout, and browser reload even when the rail or drawer is hidden.
- Unavailable/loading container tabs now render `Missing book` / `Missing chapter` and `Book` / `Chapter` in `app/src/app/shell.tsx`, and `.rail .foot-count` meets the 44px touch width under narrow/coarse media queries in `app/src/app/styles.css`.

Could not verify physical phones, live sync, or deployed service-worker behavior (and did not re-run Chromium trials independently; the mission lead reported Chromium checks at 320px, 860px, and 1,400px). No new findings; ready to approve.

## Finding 1: Important: Manuscript rail container titles omit `white-space: nowrap`, wrapping and overflowing fixed-height rows
Recommendation: fix now
Was: 1-fylj.1
Response: fixed in 11ab3393ea0d97c843639790890c72a1ece30d02
Now: fixed
Verified in `app/src/app/styles.css:535,5754`: `.container-title` sets `white-space: nowrap` (so inner `.scene-title` truncates with ellipsis inside the 32px/44px row) and shares `outline-offset: -3px` on `:focus-visible`.

## Finding 2: Important: Book and chapter tabs display the Talk icon in the tab strip
Recommendation: fix now
Was: 1-fylj.2
Response: fixed in 11ab3393ea0d97c843639790890c72a1ece30d02
Now: fixed
Verified in `app/src/app/view-icons.tsx:33-37` (`BookOpen` for books, `ListOrdered` for chapters before the `isSheetTab` fallback) with regression assertions in `app/src/app/container-page.app.test.tsx:220,242`.

## Finding 3: Important: `Try again` on `ContainerPage` cannot recover from timeline/manuscript read errors
Recommendation: fix now
Was: 1-fylj.3
Response: fixed in 11ab3393ea0d97c843639790890c72a1ece30d02
Now: fixed
Verified in `app/src/app/container-page.tsx:53-67,76,202`: both the unavailable sheet and the contents error banner render the shared `Try again` alert calling `manuscript.refresh()` (which reloads both timeline and bible), covered by `app/src/app/container-page.app.test.tsx:588-644`.

## Finding 4: Important: `Edit placement` on a chapter with a missing parent book displays "No book" while saving the missing ID
Recommendation: fix now
Was: 1-fylj.4
Response: fixed in 11ab3393ea0d97c843639790890c72a1ece30d02
Now: fixed
Verified in `app/src/app/manuscript-plan.tsx:269-271,291-294`: missing parent books and chapters render explicit `Unavailable book` / `Unavailable chapter` options so switching to `No book` or another parent fires `onChange` cleanly, covered by `app/src/app/container-page.app.test.tsx:561-586`.

## Finding 5: Important: Plan-drawer state leaks `data-rail-open` on desktop and leaves page plan buttons unresponsive when the drawer/rail is closed
Recommendation: fix now
Was: 1-fylj.5
Response: fixed in 11ab3393ea0d97c843639790890c72a1ece30d02
Now: fixed
Verified in `app/src/app/shell.tsx:134-137,149-155,190` and `app/src/app/sidebar.ts:115-123`: `data-rail-open` is guarded by `narrow`, re-invoking a plan action reveals and focuses the existing keyed form without discarding its draft, and `Escape` returns focus to the desktop opener or narrow-drawer container row (`app/src/app/container-page.app.test.tsx:646-681,770-841`).
