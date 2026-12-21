---
schema: atelier.review
schema_version: 3
round: 3
commit: eda1c5c09c75442570fcd3892b26251e89b518a8
reviewers:
- thread:delegated-task:command%3Amcp%3Acd336d14-389d-491d-a2b6-ec5edc8c2b7e%3Adelegate-task%3A124686e7-a27a-4462-a66b-c147c6c85326
model: null
verdict: approve
created_at: 2026-12-21T21:42:14.014Z
---

## Summary

Reviewed `master...eda1c5c09c75442570fcd3892b26251e89b518a8` (round 3, focusing on commit `87982e586f05c4206f87dbd41328bcbc7899fe04` and the full branch diff) against `worldcrafter-ub73`, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/workspace-writing.md`.

Checked:
- Inspected the full Round 2 → Round 3 diff (`app/src/editor/input-selection-plugin.ts`, `app/src/editor/fixtures/input-selection.tsx`, `app/package.json`, `app/bun.lock`, `docs/rebuild/workspace-writing.md`) plus the rest of the branch diff (`app/src/workspace/writing.ts`, `app/src/workspace/writing-count.ts`, `app/src/app/writing-count.tsx`, `app/src/app/world-home-page.tsx`, `app/src/app/container-page.tsx`, `app/src/app/inspector.tsx`, `app/src/app/pages.tsx`, `app/src/app/shell.tsx`, `app/src/app/styles.css`, `app/src/editor/document-editor.ts`, `PRODUCT.md`, `DESIGN.md`).
- Audited `IS_NODE_MAP_DIRTY` usage in the installed `slate-dom@0.124.0` (`dist/index.es.js`) and `slate-react@0.124.0` (`dist/index.es.js`), verified `node_modules` resolves a single shared `slate-dom@0.124.0` instance with no lockfile package/version changes, and verified in Bun that `editor.tf.select`/`insertText` set the imported `IS_NODE_MAP_DIRTY` WeakMap and React render (`useChildren`) clears it cleanly across selection updates, deselect/reselect, text edits, and multi-paragraph documents.
- Probed additional mounted `happy-dom` same-batch sequences beyond the new fixture cases: `Home` → `X` → `Y`, `ArrowRight(8)` → native `a` → native `b`, mixed native/non-native `a` → `1` → `b` and `1` → `a`, native `a` → `compositionstart`, and moving to the end of a link before `selectionchange` then typing `a`. All preserved text order and caret position.
- Ran `atelier check` (clean), `git diff --check master...eda1c5c09c75442570fcd3892b26251e89b518a8` (clean), `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit` (clean), `bun run lint` (Biome clean across 448 files), and all 9 targeted test suites (`src/editor/input-selection.test.ts`, `src/editor/document-editor.test.ts`, `src/app/writing-count.app.test.tsx`, `src/workspace/writing.test.ts`, `src/app/world-home.app.test.tsx`, `src/app/container-page.app.test.tsx`, `src/app/panes.app.test.tsx`, `src/app/scene-check.app.test.tsx`, `src/app/topics.styles.test.ts` — 198 pass, 0 fail, 1,632 assertions).

Could not check:
- The remaining test files outside the 9 suites run above (relied on the author's full `bun run check` report alongside the 198 targeted tests, TypeScript, Biome, and `atelier check` run here).
- Live Chromium geometry and simulated input trials at 320, 860, and 1,400 pixels, physical keyboards/IME, phones, Safari, live sync, or deployed workers (Chromium probes remain with the mission lead).

## Finding 1: Important: InputSelectionPlugin rewinds Slate selection when the DOM node map is dirty
Recommendation: fix now
Was: 2-zghw.3
Response: fixed in 87982e586f05c4206f87dbd41328bcbc7899fe04
Now: fixed

Verified in `app/src/editor/input-selection-plugin.ts:56-68`, `app/src/editor/fixtures/input-selection.tsx:261-308`, `app/package.json:34`, `app/bun.lock:25`, and `docs/rebuild/workspace-writing.md:122-135`. Guarding `currentSelection` on Slate's `IS_NODE_MAP_DIRTY` skips DOM-to-Slate selection reconciliation for both `onDOMBeforeInput` and `onCompositionStart` until React renders the pending Slate operation. Declaring `"slate-dom": "0.124.0"` matches Plate's exact resolved version without changing installed packages, shares the single `IS_NODE_MAP_DIRTY` WeakMap, and is documented and guarded by the same-batch regression cases (`1`/`2`/`3`, `Home` + `X` + `!`, `Backspace` + `X`, `Enter` + `X`, and `Enter` + `compositionstart`).
