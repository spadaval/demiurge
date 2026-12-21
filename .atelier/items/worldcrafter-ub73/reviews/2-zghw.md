---
schema: atelier.review
schema_version: 3
round: 2
commit: df30b543736443d9f07fca701648209490d19e46
reviewers:
- thread:delegated-task:command%3Amcp%3A628e6bde-8259-4035-b478-fb46cba7805c%3Adelegate-task%3A155ad376-b759-4afa-b111-533f801a2ea0
model: null
verdict: changes
created_at: 2026-12-21T21:31:10.146Z
---

## Summary

Reviewed `master...df30b543736443d9f07fca701648209490d19e46` (round 2, focusing on commit `8206607de5fc46e01a2b74c7f0d032d506647c10` and the full branch diff) against `worldcrafter-ub73`, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/workspace-writing.md`.

Checked:
- Inspected the full Round 1 → Round 2 diff (`app/src/app/shell.tsx`, `app/src/app/inspector.tsx`, `app/src/app/writing-count.tsx`, `app/src/app/writing-count.app.test.tsx`, `app/src/editor/input-selection-plugin.ts`, `app/src/editor/document-editor.ts`, `app/src/editor/fixtures/input-selection.tsx`, `app/src/editor/input-selection.test.ts`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/workspace-writing.md`) plus the rest of the branch diff (`app/src/workspace/writing.ts`, `app/src/workspace/writing-count.ts`, `app/src/app/world-home-page.tsx`, `app/src/app/pages.tsx`, `app/src/app/container-page.tsx`, `app/src/app/styles.css`).
- Verified Round 1 findings 1-2366.1 (mirror count inspection exemption in `app/src/app/shell.tsx:735-737`), 1-2366.2 (independent `checking` and `failedRead` handling in `app/src/app/writing-count.tsx:78-151`), and deferred finding 1-2366.3 (`key={`count:${subject.id}`}` in `app/src/app/inspector.tsx:2089-2092`).
- Audited `InputSelectionPlugin` against the installed `slate-react` (`editable.tsx`, `use-children.tsx`) and `slate-dom` (`with-dom.ts`, `dom-editor.ts`) handlers and probed uncommitted-operation / dirty-node-map event sequences in mounted `happy-dom` editors (`createDocumentEditor` + `<Plate><PlateContent /></Plate>`).
- Ran `atelier check` (clean), `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit` (clean), `bun run lint` (Biome clean across 448 files), and all 9 targeted test suites (`src/editor/input-selection.test.ts`, `src/editor/document-editor.test.ts`, `src/app/writing-count.app.test.tsx`, `src/workspace/writing.test.ts`, `src/app/world-home.app.test.tsx`, `src/app/container-page.app.test.tsx`, `src/app/panes.app.test.tsx`, `src/app/scene-check.app.test.tsx`, `src/app/topics.styles.test.ts` — 198 pass, 0 fail, 1,632 assertions).

Could not check:
- The remaining test files outside the 9 suites run above (relied on the author's full `bun run check` report alongside the 198 tests, TypeScript, Biome, and `atelier check` run here).
- Live Chromium geometry, keyboard/IME trials, Safari, physical phones, or live sync (Chromium probes and reruns remain with the mission lead).

## Finding 1: Important: Split-pane mirror unmounts its word count disclosure on pointerdown and focus
Recommendation: fix now
Was: 1-2366.1
Response: fixed in 8206607de5fc46e01a2b74c7f0d032d506647c10
Now: fixed

Verified in `app/src/app/shell.tsx:733-739` and the four new writer/reader × pointer/focus mirror tests in `app/src/app/writing-count.app.test.tsx:339-457`. Exempting `.document-mirror .writing-count` keeps the disclosure and its Refresh/Retry controls mounted without focusing the pane or altering tabs/history, while `.mirror-prose` still transfers the live editor.

## Finding 2: Important: Mixed checking and real scene failures hide the incomplete heading and read-failure recovery advice
Recommendation: fix now
Was: 1-2366.2
Response: fixed in 8206607de5fc46e01a2b74c7f0d032d506647c10
Now: fixed

Verified in `app/src/app/writing-count.tsx:78-151` and the 12 new mixed-state tests (`book`/`chapter`/`world` × `missing`/`invalid`/`disputed`/`generation`) in `app/src/app/writing-count.app.test.tsx:650-755`. Pure checking keeps `"Checking saved writing…"` with no read-failure advice; mixed scopes keep the incomplete heading, explain that validation alone will not resolve the other incomplete scenes, and preserve read-failure advice and per-scene recovery.

## Finding 3: Important: InputSelectionPlugin rewinds Slate selection when the DOM node map is dirty

Recommendation: fix now

`InputSelectionPlugin` (`app/src/editor/input-selection-plugin.ts:11-52, 64-73`) reads `window.getSelection()`, converts it via `editor.api.toSlateRange(selection, ...)`, and calls `editor.tf.select(range)` on both `onDOMBeforeInput` and `onCompositionStart` without checking whether Slate has uncommitted operations whose DOM update has not yet rendered (`IS_NODE_MAP_DIRTY` in `slate-dom/src/plugin/with-dom.ts:207-220`, cleared on React render in `slate-react/src/hooks/use-children.tsx:49`).

Slate itself refuses to translate DOM selections while `IS_NODE_MAP_DIRTY.get(editor)` is `true` (`slate-react/src/components/editable.tsx:258, 634, 687`) because every Slate edit (`insert_text`, `remove_text`, `split_node`, `merge_node`, `insert_node`, `remove_node`, `move_node`, `set_selection`) updates `editor.children` and `editor.selection` synchronously while the DOM and its `Selection` still show the pre-operation text and caret until React commits. Because `InputSelectionPlugin` runs before Slate's own dirty guard and unconditionally syncs from the still-unrendered DOM, any `insertText` `beforeinput` or `compositionstart` arriving before React commits a preceding non-native Slate edit rewinds `editor.selection` back to the stale pre-edit DOM range.

Reproduced against the mounted `createDocumentEditor` + `<Plate><PlateContent /></Plate>` editor when consecutive events arrive within the same React batch (before the first edit commits to the DOM), compared with `InputSelectionPlugin` disabled:
- Rapid non-native digits `"1"`, `"2"`, `"3"` at offset 7 in `"Copper bells rang."`: produces `"Copper 321bells rang."` (reversed, caret at 8) with `InputSelectionPlugin`, vs `"Copper 123bells rang."` (caret at 10) without it.
- Non-native offset-0 `"X"` followed by `"!"` at offset 0: produces `"!XCopper bells rang."` (transposed, caret at 1) with `InputSelectionPlugin`, vs `"X!Copper bells rang."` (caret at 2) without it.
- `Enter` (`insertParagraph`) followed by `"X"` at offset 7: jumps `editor.selection` back to `[0, 0]` offset 7 instead of inserting `"X"` on the new paragraph (`["Copper ", "Xbells rang."]`).
- `Enter` (`insertParagraph`) followed by `compositionstart`: jumps `editor.selection` back to `[0, 0]` offset 7 instead of staying at `[1, 0]` offset 0.
- `Backspace` (`deleteContentBackward`) followed by `"X"` at offset 7: moves `editor.selection` back forward to offset 7 instead of keeping offset 6.

`app/src/editor/fixtures/input-selection.tsx` did not catch this because every `type("X")` / `type("Y")` sequence flushes React in a separate `await act(...)` between keystrokes.

Skip DOM-to-Slate selection reconciliation in both `onDOMBeforeInput` and `onCompositionStart` whenever Slate has uncommitted operations pending React render/commit (for example via Slate's `IS_NODE_MAP_DIRTY` check or equivalent plugin-level dirty tracking cleared after commit). Verified in a mounted probe that guarding both handlers on `IS_NODE_MAP_DIRTY` fixes all five cases above while keeping `Home` → `X` / `compositionstart` reconciliation working cleanly. Add same-batch regression cases to `app/src/editor/fixtures/input-selection.tsx` covering consecutive non-native typing, `Enter` + typing, and `Enter` + `compositionstart`.
