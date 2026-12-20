---
schema: atelier.review
schema_version: 3
round: 1
commit: fc1f8e636c20c088b64cb9d98ec87786f6660d5b
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A1028eb22-ae35-46ef-a43d-64761b802963
model: null
verdict: changes
created_at: 2026-12-20T15:13:13.459Z
---

## Summary

Reviewed the full branch diff (`master...fc1f8e636c20c088b64cb9d98ec87786f6660d5b`, 22 files) against the Goal, Scope, every Done when line, `PRODUCT.md`, and `DESIGN.md`. Ran `bun run check` in `app` (`tsc --noEmit`, `biome check` across 374 files, and `bun test`: 2,518 passing tests across 130 files, 0 failures) and `git diff --check` (clean). Exercised live mounted scenarios in Happy DOM covering repeated-title books/chapters, `aria-current="page"`, tab strip icons, preview vs. kept tab behavior on edit, desktop and narrow drawer `Plan chapter` / `Escape` focus behavior, split panes, TanStack Router URL round-trips for legacy and JSON-looking IDs, and `Edit placement` on a chapter with a missing parent book.

Could not verify real browser visual layout/density, physical phone touch behavior, or live sync/service-worker behavior (Chromium trials remain with the mission lead).

- **Complexity:** medium — introduces book/chapter planning sheets and shared session drafts (`container-page.tsx`, `manuscript-pages.ts`), durable `/book` and `/chapter` routes/tabs, split disclosure/title/edit rows in the Manuscript rail, and shared sidebar `planTarget` state across `shell.tsx`, `rail.tsx`, `sidebar.ts`, `manuscript-plan.tsx`, `world-home-page.tsx`, and `services.ts`.
- **Value:** high — the mission outcome requires opening and editing empty or populated books and chapters before writing prose.
- **Risk of merging it:** medium — touches primary Manuscript sidebar rows, tab strip presentation, and planning drawer flows where layout wrapping, misleading tab icons, broken error retries, and form-drawer dead ends will surface in normal use, though all are cheap to fix before merge.

The value easily justifies the change; the scope is well bounded (no `Shrink:` or `Reject:`), and the core projection, field draft persistence, recovery links, conflict fallback, and first-prose identity behavior are solid. Five concrete defects in styling, tab icons, error retry, missing-parent placement editing, and drawer/desktop focus handling should be fixed before landing.

## Finding 1: Important: Manuscript rail container titles omit `white-space: nowrap`, wrapping and overflowing fixed-height rows

Recommendation: fix now

`app/src/app/rail.tsx:537-563` moved `<span className="scene-title">` out of `.tree-fold` and into `<Link className="container-title">`. Previously, `.tree-fold` (`app/src/app/styles.css:514-529`) provided `white-space: nowrap`, which made `.scene-title` (`overflow: hidden; text-overflow: ellipsis;` at `styles.css:559-562`) truncate to one line.

The new `.container-title` rule (`app/src/app/styles.css:5748-5765`) sets fixed `height: 32px` (and `44px` at `<= 860px` or coarse pointers) without `white-space: nowrap` or `overflow: hidden`. In a 280px rail with the 72px chronology gutter, 32px/44px disclosure button, and 32px/44px Edit button, `.container-title` has only ~111px–135px of width; any normal multi-word book or chapter title (even `"Untitled chapter"`) will wrap across multiple lines instead of truncating with an ellipsis, overflowing vertically out of its fixed row height and colliding with adjacent rows. `.container-title:focus-visible` also omits the `outline-offset: -3px` treatment used by `.tree-fold:focus-visible` and `.scene-row:focus-visible`.

Add `white-space: nowrap` (and `outline-offset: -3px` on `:focus-visible`) to `.container-title`, or put `white-space: nowrap` directly on `.scene-title`.

## Finding 2: Important: Book and chapter tabs display the Talk icon in the tab strip

Recommendation: fix now

`app/src/app/tab-routes.ts:29-30` encodes container tabs as sheet tabs (`sheet:book/<id>` and `sheet:chapter/<id>`), so `isSheetTab(tab)` is `true`. In `app/src/app/view-icons.tsx:30-49`, `TabIcon` handles `folderOfTab(tab)`, `worldTabAt(tab)`, `SETTINGS_TAB`, `OVERVIEW_TAB`, and `SCRATCHPAD_TAB`, then falls through to `isSheetTab(tab) ? MessagesSquare : FileText`.

Verified live against the mounted shell: opening `/book?id=b1` renders `<svg class="lucide lucide-messages-square">` on the tab. Every book or chapter tab in normal use therefore appears as a Talk discussion tab in the tab strip. Add an explicit `containerOfTab(tab)` branch in `TabIcon` (e.g. `BookOpen` or another distinct manuscript icon, alongside a regression assertion).

## Finding 3: Important: `Try again` on `ContainerPage` cannot recover from timeline/manuscript read errors

Recommendation: fix now

In `app/src/app/container-page.tsx:297-311`, the error banner renders whenever `readProblem || manuscriptState.kind === "error"`, and its `Try again` button calls `bible.refresh()`. When `manuscriptState.kind === "error"` is caused by a timeline load error (`app/src/app/manuscript.ts:170-171, 206-217`), `bible.refresh()` only reloads story records and never retries `timeline.load()`, leaving `timelineError` set and `"Contents are unavailable until the manuscript can be read."` stuck until a full reload. `world-home-page.tsx:162` avoids this by calling `manuscript.refresh()`, which refreshes both timeline and bible together.

Additionally, in the unavailable branch (`app/src/app/container-page.tsx:163-194`), if initial reading fails (`readProblem` is set and `!story`), there is no `Try again` button (unlike `app/src/app/folder-page.tsx:66-76`). Call `manuscript.refresh()` from `Try again` in the contents error banner and offer a `Try again` control when `readProblem` causes the unavailable state.

## Finding 4: Important: `Edit placement` on a chapter with a missing parent book displays "No book" while saving the missing ID

Recommendation: fix now

A chapter whose `bookId` points to a missing book is omitted from the sidebar tree (`manuscript.ts:394-445`), so its `/chapter?id=...` sheet is where a writer now reaches it and clicks `Edit placement` (`container-page.tsx:284`).

Verified live: opening `Edit placement` on a chapter with `bookId: "missing-parent"` initializes `book` state in `app/src/app/manuscript-plan.tsx:39-43` to `"missing-parent"`, which is not in the Book `<select>` options (`manuscript-plan.tsx:252-266`). The select visually falls back to displaying `"No book"` (`""`), yet submitting `Save plan` fails with `"book missing-parent does not exist"`. Because `"No book"` is already visually selected, the writer cannot directly pick `"No book"` (no `change` event fires) without first choosing another book and then switching back.

When `original?.bookId` is missing from `story.books`, include an explicit `<option value={original.bookId}>Unavailable book</option>` (or similar) so the displayed selection matches the stored parent and choosing `"No book"` or an existing book fires `onChange` cleanly.

## Finding 5: Important: Plan-drawer state leaks `data-rail-open` on desktop and leaves page plan buttons unresponsive when the drawer/rail is closed

Recommendation: fix now

Two related bugs stem from `app/src/app/shell.tsx:134-136` and `app/src/app/sidebar.ts:1130-1169`:

1. `shell.tsx:134-136` calls `setRailOpen(true)` whenever `planTarget` becomes non-null even when `narrow` is `false` (desktop), leaving `data-rail-open=""` set on `.workspace` (`shell.tsx:180`). Verified live on desktop: clicking `Plan chapter` sets `data-rail-open`, so pressing `Escape` hits the `document.querySelector(".workspace[data-rail-open]")` branch in `sidebar.ts:1159` and moves focus to `.container-title` in the rail instead of returning focus to the invoking `Plan chapter` button on the page (`DESIGN.md` states "focus returns to the invoking control on close"), and leaves `data-rail-open` set on desktop until a route change.
2. When a writer has an unfinished plan form (`planTarget !== null`) and closes the phone drawer (either via the drawer shade or by following a link, which closes the drawer via `setRailOpen(false)` while preserving `planTarget` per `DESIGN.md`) — or collapses the desktop rail with `⌘B` — clicking `Plan chapter`, `Plan scene`, or `Edit placement` hits the early return `if (target && store.get().planTarget) return;` (`sidebar.ts:1132`) before opening the drawer or uncollapsing the sidebar. The buttons appear completely dead and give no indication that an unfinished form is waiting in the hidden rail.

Guard `setRailOpen(true)` / `data-rail-open` with `narrow`, and when `requestPlan(target)` refuses to replace an existing `planTarget`, still uncollapse the rail / open the drawer (and focus the existing form) so the writer sees the unfinished form immediately.

## Finding 6: Useful: Unavailable book/chapter tabs show "Untitled book"/"Untitled chapter" in the tab strip

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 11ab339. Missing records now have Missing book or Missing chapter labels distinct from intentionally blank titles. The missing-chapter tab regression passes and 2-dto3 verified the change.

In `app/src/app/shell.tsx:906-918`, `TabStrip`'s `titleOf` returns `records.find((r) => r.id === container.id)?.title || \`Untitled ${container.kind}\`` both when a book/chapter has an intentional blank title and when the record is missing or still loading. Compare with `folderId` immediately below (`shell.tsx:920-925`), which distinguishes `"Missing folder"` and `"Folder"` from a blank name. Distinguishing `"Missing book"` / `"Missing chapter"` (and `"Book"` / `"Chapter"` while loading) would keep missing-container tabs consistent with folders and with the page heading (`"This book is unavailable."`).
