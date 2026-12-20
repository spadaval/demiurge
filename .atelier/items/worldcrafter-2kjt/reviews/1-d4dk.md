---
schema: atelier.review
schema_version: 3
round: 1
commit: 20b912dbb5d54f11a463d4aaca137a48f4156378
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A82daf204-9905-4d6a-bbff-8c49847a8819
model: null
verdict: changes
created_at: 2026-12-20T13:22:41.518Z
---

## Summary

- **Complexity:** medium — reorganizes rail hierarchy and responsive CSS, moves `HistoryControl` ownership and modal/drawer Escape coordination into `Shell`, updates visible history language, and adds controlled-clock regression tests.
- **Value:** high — delivers the two-place Manuscript/World navigation and permanent workspace-scoped Versions control directly required by the mission outcome.
- **Risk of merging it:** medium — the CSS specificity bug in Finding 1 crushes manuscript row labels in books with a chronology spark on phones (`<= 860px`) and coarse-pointer devices; once fixed, risk is low.

Checked the full diff (`master...20b912dbb5d54f11a463d4aaca137a48f4156378`) and full surrounding source files (`rail.tsx`, `shell.tsx`, `history-control.tsx`, `history-dialog.tsx`, `history-session.ts`, `sidebar.ts`, `media.ts`, `styles.css`, `history.css`, `repository.ts`, `bundle.ts`, `settings.tsx`, `import-mode.tsx`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/history.md`, and all modified test suites), grepped for leftover branch/draft/history strings across `app/src/` and docs, and ran `bun run check` in `app/` (`tsc --noEmit`, `biome check`, and all 2,458 tests across 128 files passed).

Verified in code and tests:
- Two primary `<h2>` headings (`Manuscript` and `World`), with `World` opening `/overview` independently of its fold button, focused-pane current marker preserved, `Wiki`, `World Scratchpad`, and `Continuity` nested inside `World`, `Story planning` nested inside `Manuscript`, standalone Overview/Scratchpad rows removed, and per-world section/tree fold keys preserved.
- `Versions` and `Settings` grouped under `Workspace controls` outside the content tree, with no dead Trash link.
- `HistoryControl` owned by `Shell`, maintaining one `60000ms` checkpoint interval across dialog, drawer, collapse, and split changes, zero runners for readers, and clean unmount; dialog checkpoint pinning, checkout guards before and after flush, failed flush handling, Activity recovery, and world-bound return to `/overview`.
- Drawer dismissal on followed links including the current URL with focus moving to `.pane[data-focused="true"]`; document-level Escape handling in `HistoryDialog` with synchronous `task` guard, `Shell` Escape and workspace shortcuts (`⌘B`, `⌘\`) deferring to `dialog[open]`, and focus returning to `.history-open` in the open drawer.
- History branches consistently called versions across visible controls, confirmations, imports, and generated messages while preserving Git refs (`refs/heads/drafts/<id>`), catalog fields, bundle format, loose `Drafts`, and unsent discussion drafts.

Could not check in a live Chromium/phone browser (no dev server or browser trial was run); CSS layout and specificity were audited directly against `styles.css` and `history.css`.

## Finding 1: Important: Chronology spark rows keep desktop `padding-right: 106px` alongside `116px` right margin on phone and coarse-pointer screens

Recommendation: fix now

In `app/src/app/styles.css`, the desktop rule at lines 5406–5408:
```css
.reading-order:has(.spark) .manuscript-item :is(.scene-row, .tree-fold) {
  padding-right: 106px;
}
```
has specificity `(0, 4, 0)`.

Inside the new `@media (max-width: 860px), (any-pointer: coarse)` block:
- Lines 5563–5566 set `padding-right: 8px` on `.rail .manuscript-item :is(.scene-row, .tree-fold)`, which has specificity `(0, 3, 0)` and therefore loses to line 5406 whenever `.reading-order:has(.spark)` matches.
- Lines 5571–5575 set `margin-right: 116px` on `.rail .reading-order:has(.spark) .manuscript-item :is(.scene-row, .tree-fold)` (specificity `(0, 5, 0)`) and lines 5579–5581 set `width: calc(100% - 116px)` on `.tree-fold`, without resetting `padding-right: 8px`.

Because `* { box-sizing: border-box; }` applies, any book with at least one dated scene (rendering `.spark`) gives every book fold, chapter fold, and scene row both `116px` right margin/width reduction and `106px` right padding inside a `251px–256px` inner rail width (`min(280px, 86vw) - 24px` at 320px; `280px - 24px` at 860px or coarse-pointer desktop). Combined with `padding-left: 20px / 34px / 48px` by nesting depth, the available content width collapses to `9px–14px` at depth 0 and `0px` at chapter/scene depths (`depth >= 1`), making book, chapter, and scene titles unreadable on phones through 860px and on coarse-pointer devices. The happy-dom chronology test only checks SVG `height` and `<circle cy>` attributes and does not evaluate stylesheet rules.

Add `padding-right: 8px;` to `.rail .reading-order:has(.spark) .manuscript-item :is(.scene-row, .tree-fold)` at `app/src/app/styles.css:5571–5575`.

## Finding 2: Useful: Manuscript `Plan` and `New scene` buttons render below `Story planning`

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 3090dfe. The sidebar tests put Plan and New scene before Story planning. The second review confirmed the order.

`StorySection` (`app/src/app/rail.tsx:246–308`) passes `Plan` and `New scene` through `SidebarSection`'s `actions` prop, which renders `.sidebar-actions` after `.sidebar-body`. Because `Story planning` (`Scene order`, `Timeline`, `Cast & motivations`) is now nested at the end of `StorySection`'s children, `Plan` and `New scene` sit below `Story planning` rather than directly following the manuscript and loose drafts (as described in `DESIGN.md`: "Plan follows the manuscript beside New scene").

## Finding 3: Useful: Residual `"history"` dialog references in error messages and help doc

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 3090dfe. The second review checked the Versions wording in the recovery messages and help.

While history branches are consistently renamed to versions, a few user-visible error and help messages still refer to the `Versions` control/dialog by its old `"History"` name:
- `app/src/history/repository.ts:82`: `"There are newer edits. Refresh history before continuing."`
- `app/src/history/repository.ts:228`: `"The world changed since review. Reopen history to compare again."`
- `app/src/storage/revisions.ts:8`: `"The world changed during this operation. Refresh history and try again."`
- `docs/rebuild/history.md:14`: `"History requires the browser's exclusive writer lock."`

## Finding 4: Useful: `World` disclosure button inside `<h2>` and empty `<li>` in demo `Workspace controls`

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 3090dfe. Chromium announced World as the heading. The sidebar tests check the separate disclosure and the absence of an empty Versions row.

1. In `app/src/app/rail.tsx:143–164`, `<button aria-label="Fold World">` is nested inside `<h2>` alongside `<Link>World</Link>`, so assistive technology computes the `<h2>` accessible name as `"Fold World World"` instead of `"World"`. Placing the fold button as a sibling before `<h2>` inside a flex wrapper keeps the heading name clean.
2. In `app/src/app/rail.tsx:880–886`, `<li><HistoryTrigger /></li>` is rendered unconditionally even when `services.history` is absent (synthetic demo worlds), leaving an empty `<li></li>` in `<ul aria-label="Workspace controls">`.
