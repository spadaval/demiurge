---
schema: atelier.review
schema_version: 3
round: 2
commit: 91ec389d9dd73a6a6b0d13eefeb3a4d87118bc47
reviewers:
- thread:delegated-task:command%3Amcp%3Ac3cbfecf-0ea6-457f-8804-7f641482f481%3Adelegate-task%3Aaf8d2670-6d52-4181-87b8-4c2b0e5101a0
model: null
verdict: approve
created_at: 2026-12-20T01:36:31.590Z
---

## Summary

Reviewed the full diff (`master...91ec389d9dd73a6a6b0d13eefeb3a4d87118bc47`) and the round-2 delta (`e3f115153b4ec34ced3d67df3319e25cfba695f0..91ec389d9dd73a6a6b0d13eefeb3a4d87118bc47`), read `app/src/app/shell.tsx`, `app/src/workspace/tabs.ts`, `app/src/workspace/workspace.ts`, `app/src/app/pages.tsx`, `app/src/app/anchored-talk.tsx`, `app/src/app/sources.tsx`, `app/src/app/settings.tsx`, `app/src/app/topics.tsx`, `app/src/app/gloss.tsx`, `app/src/app/inspector.tsx` buttons, and `DESIGN.md`. Ran `bun run check` (`tsc --noEmit`, `biome check` on 326 files, and 2,166 tests across 113 files) and `bun run build` in `app/` — both passed.

Both round-1 `fix now` findings are resolved cleanly in `a62833c4` and covered by rendered tests in `app/src/app/panes.app.test.tsx` and `app/src/app/inspector.test.tsx`. The deferred round-1 finding (`1-fez5.3`, Enter on an inactive preview tab) was also resolved in `a62833c4` by gating the Enter-to-keep handler on `isActive && !e.repeat` and is tested in merged-pane keyboard navigation. I could not visually inspect italic tab rendering or real touch scrolling in a live browser, though `source-sans-3-*-600-italic` bundles cleanly in `dist/assets/` and `onPointerDownCapture` skips `pointerType === "touch"`.

## Finding 1: Critical: Following links inside a preview page pins the page being left and fills the tab strip
Recommendation: fix now
Was: 1-fez5.1
Response: fixed in a62833c4d68c5b1801e39289775d086ec6a67502
Now: fixed

Verified in `app/src/app/shell.tsx` (`Pane`'s `interact` ignores `OVERVIEW_TAB` and `target.closest("a[href]")` before checking `.prose`/control selectors, and `onKeyDownCapture` was removed) and tested in `app/src/app/panes.app.test.tsx` ("following Overview actions and in-page links reuses the preview") and `app/src/app/inspector.test.tsx` (World report -> record -> prose -> Back stays one preview tab).

## Finding 2: Important: Scrolling, blank-space clicks, and non-editing shortcuts inside `.page` keep the preview tab
Recommendation: fix now
Was: 1-fez5.2
Response: fixed in a62833c4d68c5b1801e39289775d086ec6a67502
Now: fixed

Verified in `app/src/app/shell.tsx`: `onKeyDownCapture` was removed from `.page`; pointer/click keeping is narrowed to form fields, editable/mirrored prose, and clicked buttons/summaries; touch `pointerdown` waits for `click`; and `GenerationShortcuts` explicitly calls `keepTab` before firing. Covered by "scrolling, shortcuts and clicking empty space leave a preview temporary" in `app/src/app/panes.app.test.tsx`.
