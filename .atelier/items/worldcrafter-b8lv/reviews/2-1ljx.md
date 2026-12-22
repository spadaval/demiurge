---
schema: atelier.review
schema_version: 3
round: 2
commit: ca89241987c70ab2ce1cb5d3f0b99161f320b3a8
reviewers:
- thread:delegated-task:command%3Amcp%3A79d7d17c-c533-48b4-b713-98e8259eaa83%3Adelegate-task%3A3b2359ee-ef64-4b42-9542-b7b646c94b1e
model: null
verdict: approve
created_at: 2026-12-22T00:34:20.143Z
---

## Summary

Reviewed round 2 (`master...ca89241987c70ab2ce1cb5d3f0b99161f320b3a8`, and specifically the round-2 fixes in `c19c8e04`) across `app/src/app/find-dialog.tsx`, `app/src/app/find-focus.ts`, `app/src/app/find.css`, `app/src/app/shell.tsx`, `app/src/editor/document-editor.ts`, `app/src/app/find-dialog.app.test.tsx`, `app/src/app/fixtures/find-input.tsx`, `docs/rebuild/find.md`, `PRODUCT.md`, and `DESIGN.md`, checked against `app/src/workspace/find.ts`, `app/src/workspace/tabs.ts`, `app/src/workspace/workspace.ts`, `app/src/app/tab-routes.ts`, and `app/src/app/router.tsx`.

Verified:
- `1-ooem.1` (Critical) is fixed: `FindDialog`'s activation callback closes the modal before publishing navigation, then runs `focusPane(paneId)`, `navigate(tabRoute(tab))`, and `latestBeside.current?.open(tab, { paneId, same: !side })` in one `flushSync` pass so `useUrlSync` sees the destination URL and destination pane together without replacing the source pane's preview or active tab.
- Both deferred round-1 findings were also fixed cleanly: `findReturnFocus().release(true)` reads `IS_NODE_MAP_DIRTY` before `editor.tf.select(current)` (so moved/cleared selections still restore synchronous directional DOM endpoints while unrendered text edits avoid stale DOM conversion), and `FindButton` binds its own `PaneIdContext` and button element so virtual clicks into an unfocused pane target and return to that pane.
- Focused-result `Command`/`Control`+`Enter` opens once beside while suppressing duplicate native activation, plain `Enter`/`Space` retains native button activation, and IME composition (`compositionstart`/`compositionend`, `isComposing`, `keyCode === 229`) and pending-read guards prevent spurious or duplicate activations.
- Executed targeted Bun suites (`src/find/text.test.ts`, `src/workspace/find.test.ts`, `src/app/find-dialog.app.test.tsx`, `src/app/panes.app.test.tsx`, `src/editor/input-selection.test.ts`: 148 tests, 1,099 assertions passed), all `src/editor/` tests (73 tests, 544 assertions passed), Biome lint (467 files clean), `tsc --noEmit` (clean), `git diff --check`, and `atelier check`.
- Ran additional mounted Happy DOM probes beyond the suite covering `/doc/$documentId` routes (which have `beforeLoad` hooks) opened beside and in-pane with Back/Forward and same-document beside opens, virtual Find button clicks opening beside from an unfocused pane, and Escape during a held activation read restoring focus while leaving the late callback inert; all passed.

Could not check real Chromium layout/44px touch target geometry, 320px horizontal overflow, native `<dialog>` focus trapping, screen-reader announcements, real browser IME/selection timing, physical phones, Safari, live sync, or deployed workers (all accurately recorded in the item's integration limits and `docs/rebuild/find.md`; Chromium trials belong to the mission lead).

No new findings; approving.

## Finding 1: Critical: Opening a Find result beside clobbers the invoking pane and duplicates the target in both panes
Recommendation: fix now
Was: 1-ooem.1
Response: fixed in c19c8e04c113c8215ce93b46bd15a91dbe295c43
Now: fixed
Verified in `app/src/app/find-dialog.tsx:222-234`, mounted regression tests across home/preview/pinned/split/three-pane/just-edited/reader/merged/delayed cases (`app/src/app/find-dialog.app.test.tsx`), and additional mounted probes on `/doc/$documentId` routes and virtual unfocused-pane beside opens.
