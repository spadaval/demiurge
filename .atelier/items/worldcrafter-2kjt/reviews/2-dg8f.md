---
schema: atelier.review
schema_version: 3
round: 2
commit: 449927917c8c1b156fd53d85ab87f8d53067a7ae
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A5e1c3958-a0c0-48e9-beb4-6509d4bdeb86
model: null
verdict: approve
created_at: 2026-12-20T13:36:09.302Z
---

## Summary

Reviewed the round-2 fix commit (`3090dfefa37a96359defedc50cdbc9f8b2240c2b`) and the full branch diff (`master...449927917c8c1b156fd53d85ab87f8d53067a7ae`), including `styles.css`, `worlds.css`, `history.css`, `rail.tsx`, `shell.tsx`, `history-control.tsx`, `history-dialog.tsx`, `history-session.ts`, `sidebar.ts`, `repository.ts`, `bundle.ts`, `revisions.ts`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/history.md`, and the updated tests (`sidebar.app.test.tsx`, `manuscript.app.test.tsx`, `topics.styles.test.ts`). Ran `bun run check` in `app/` (`tsc --noEmit`, `biome check` on 363 files, and all 2,460 tests / 228,548 assertions across 128 files passed).

Verified that `1-d4dk.1` is fixed:
- `.reading-order:has(.spark) .scene-list` now reserves the 72px chronology gutter once for the list instead of duplicating right padding and margin on individual rows.
- `.manuscript-item` uses a two-column grid (`minmax(0, 1fr) auto`) so `.manuscript-edit` takes its own column only when rendered (and collapses to `0` in read-only mode) without overlapping the row text or `.spark`.
- Indentation uses `--depth` (`calc(20px + var(--depth) * 14px)` normally, `calc(8px + var(--depth) * 9px)` beside `.spark`), removing the inline `padding-left` override.
- Under `@media (max-width: 860px), (any-pointer: coarse)`, `.reading-order:has(.spark) .scene-row` stacks icon, position, and optional flashback year on row 1 (`16px`) above a full-width `.scene-title` on row 2 (`20px`) within the `44px` height matching `ChronologySpark`.
- Round 2 also resolved the round-1 `defer` notes (`Plan`/`New scene` before `Story planning`, disclosure button outside `<h2>`, omitting the empty `<li>` in demo `.workspace-controls`, and updating remaining `"history"` instructions/errors to `Versions`), fixed `.world-switch` `44px` touch height on coarse pointers, and added focus fallback to `.rail-toggle[aria-expanded="false"]` when a resize hides the Versions trigger or Escape closes the drawer.

Could not run a live Chromium/touch-device pass myself; verified CSS cascade, specificity, grid geometry, DOM structure, and all automated checks directly.

## Finding 1: Important: Chronology spark rows keep desktop `padding-right: 106px` alongside `116px` right margin on phone and coarse-pointer screens
Recommendation: fix now
Was: 1-d4dk.1
Response: fixed in 3090dfefa37a96359defedc50cdbc9f8b2240c2b
Now: fixed

Fixed in `3090dfefa37a96359defedc50cdbc9f8b2240c2b`: removed the conflicting `padding-right: 106px` / `margin-right: 116px` / `width: calc(100% - 116px)` rules in favor of a single `72px` right gutter on `.reading-order:has(.spark) .scene-list`, a dedicated `auto` grid column for `.manuscript-edit`, `--depth`-based padding, and a two-row `44px` `.scene-row` grid beside `.spark` on phones and coarse pointers. Covered by new stylesheet and DOM assertions in `app/src/app/topics.styles.test.ts` and `app/src/app/sidebar.app.test.tsx`.
