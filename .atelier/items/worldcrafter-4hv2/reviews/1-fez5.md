---
schema: atelier.review
schema_version: 3
round: 1
commit: e3f115153b4ec34ced3d67df3319e25cfba695f0
reviewers:
- thread:delegated-task:command%3Amcp%3Ac3cbfecf-0ea6-457f-8804-7f641482f481%3Adelegate-task%3Ab7885712-665d-4aab-b374-2546db23d1a1
model: null
verdict: changes
created_at: 2026-12-20T01:24:34.496Z
---

## Summary

Checked the full diff (`master...e3f115153b4ec34ced3d67df3319e25cfba695f0`), read `app/src/workspace/tabs.ts`, `app/src/workspace/workspace.ts`, `app/src/app/shell.tsx`, `app/src/app/pages.tsx`, `app/src/app/router.tsx`, `app/src/app/rail.tsx`, `app/src/app/styles.css`, `app/src/app/fonts.ts`, and `DESIGN.md`. Ran `bun run check` (`tsc --noEmit`, `biome check`, 2,164 tests across 113 files) and `bun run build` in `app/` — both passed. Also ran a live happy-dom reproduction against the rendered `<Shell>` for in-page navigation, scrolling/shortcut keys, `.page` pointerdowns, and keyboard `Enter` on an inactive preview tab. I could not visually inspect italic rendering in a real browser, though `source-sans-3/600-italic.css` and `400-italic.css` both bundle in `dist/assets/`.

- **Complexity:** medium — adds per-pane `preview` state across `tabs.ts` (including persistence and multi-pane transitions), document-hold cleanup in `workspace.ts`, and interaction listeners in `shell.tsx`.
- **Value:** high — browsing scenes, World inspector reports, articles, and Talk ledgers without cluttering the tab strip is directly valuable in daily use.
- **Risk of merging it:** medium — workspace state, persistence, and session-hold cleanup are sound, but the capture listeners on `.page` in `shell.tsx` over-trigger during normal in-page browsing and scrolling, making preview tabs stick unexpectedly.

The value is worth the change, and the `tabs.ts` / `workspace.ts` state and session lifecycle work is solid. Two `fix now` issues in `shell.tsx`'s `.page` interaction handlers prevent in-page browsing and scrolling from behaving as specified.

## Finding 1: Critical: Following links inside a preview page pins the page being left and fills the tab strip

Recommendation: fix now

**Broken requirement:** Goal ("Let writers browse pages without filling the tab strip and keep pages they work on") and Done when line 1 ("Opening a new page replaces the one italic preview in that pane. Selecting an existing tab preserves it.").

In `app/src/app/shell.tsx` (`Pane`, lines 764–774), `<div className="page">` calls `keep()` in the capture phase on every `pointerdown`, `click`, and `Enter` `keydown`:

```tsx
<div
  className="page"
  onPointerDownCapture={keep}
  onClickCapture={keep}
  onInputCapture={keep}
  onChangeCapture={keep}
  onKeyDownCapture={(event) => {
    if (!["Tab", "Shift", "Control", "Alt", "Meta"].includes(event.key))
      keep();
  }}
>
```

Because capture runs before the target navigates, clicking (or pressing `Enter` on) any in-page link (`<Link>` in World inspector reports like Cast / Scene order / Timeline / Questions / Contradictions, record backlinks in World articles, topic links in World inbox / Open topics / Talk pages, or Overview's navigation buttons like "Continue …" and "Set up a model" / "Model settings") keeps the preview tab first, and then opens the destination as an additional tab instead of replacing the preview.

**Reproduced:** Rendering `<Shell>` in happy-dom at `/overview` (`open: ["sheet:overview"], preview: "sheet:overview"`):
1. Clicking "Set up a model" inside `.page` resulted in `open: ["sheet:overview", "sheet:settings"], preview: "sheet:settings"` (Overview was pinned).
2. Navigating to `/topics` (`preview: "sheet:topics"`) and clicking its in-page `<Link>` to `/topics/closed` resulted in `open: ["sheet:overview", "sheet:topics", "sheet:topics/closed"], preview: "sheet:topics/closed"` (Open topics was pinned).

Existing tests only navigated via `router.navigate(...)` or sidebar links outside `.page`, so in-page browsing was not exercised.

Avoid calling `keep()` when the user is following an in-pane navigation link (and/or Overview navigation action) inside `.page`, and add a rendered test covering browsing through in-page links (for example, from a World report or topics ledger into a linked page) showing that the preview tab is replaced rather than kept.

## Finding 2: Important: Scrolling, blank-space clicks, and non-editing shortcuts inside `.page` keep the preview tab

Recommendation: fix now

**Case / unsupported claim:** The Report claims "Passive focus and scrolling leave it temporary," and in normal reading/browsing a writer scrolls long scenes, reports, or articles or toggles the sidebar (`⌘B` / `Ctrl+B`) while focus is inside `.page`.

In `app/src/app/shell.tsx` (lines 764–774):
1. `onKeyDownCapture` only excludes `["Tab", "Shift", "Control", "Alt", "Meta"]`. Pressing keyboard scroll keys (`PageDown`, `PageUp`, `ArrowDown`, `ArrowUp`, `Home`, `End`, ` `), `Escape` (e.g., closing the narrow-screen drawer), or modifier shortcuts like `⌘B` / `Ctrl+B` (toggle sidebar, whose capture listener on `document` calls `preventDefault()` but not `stopPropagation()`) or `⌘C` / `⌘F` inside `.page` calls `keep()`.
2. `.page` is the pane's vertical scroll container (`overflow-y: auto` in `app/src/app/styles.css`, line 1338). Because `onPointerDownCapture={keep}` triggers for any target inside `.page` including `.page` itself (`event.target === event.currentTarget`), dragging `.page`'s scrollbar or clicking blank margin/whitespace outside editable/interactive content keeps the preview tab.

**Reproduced:** Rendering `<Shell>` in happy-dom:
- With `doc1` as preview, dispatching `keydown` `PageDown` on `.page` cleared `preview`.
- With `doc2` as preview, dispatching `keydown` `Meta+b` on `.page` cleared `preview`.
- With `/inbox` as preview, dispatching `pointerdown` directly on `.page` cleared `preview`.

Narrow the `.page` keep handlers so scrolling (`PageUp`/`PageDown`/arrows/`Home`/`End`/unfocused `Space`, scrollbar/blank-container `pointerdown`) and non-editing shortcuts (`Escape`, `⌘B`/`Ctrl+B`, copy/find, etc.) leave the preview temporary, while keeping genuine page interaction (editing, clicking into prose/inputs, toggling page controls). Add test coverage for keyboard scrolling and non-editing shortcuts.

## Finding 3: Useful: Pressing Enter on an inactive preview tab keeps it instead of selecting it as a preview

Recommendation: defer
Dropped by f14f75f2-d3f7-4e9e-bd1d-0829daa18624: Fixed in a62833c and verified in review 2-sxsv. Enter selects an inactive preview and keeps an active one. The merged-strip test covers both cases.

In `app/src/app/shell.tsx` (`TabStrip`, line 1031), `onKeyDown` runs `if (preview && e.key === "Enter") keep();` regardless of whether the preview tab is currently active (`isActive`). With a mouse, single-clicking an inactive preview selects it while keeping it temporary and double-clicking keeps it; with a keyboard, `Enter` is the only way to activate an `<a>` tab link, so a keyboard user cannot select an inactive preview tab without immediately pinning it. Gating the `Enter`-to-keep shortcut on `isActive` (so first `Enter` selects the preview and a second `Enter` on the active preview keeps it) would align keyboard and pointer behavior.
