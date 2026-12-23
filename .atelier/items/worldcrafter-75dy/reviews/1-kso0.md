---
schema: atelier.review
schema_version: 3
round: 1
commit: c6deb8d1feba3d855d9a504e1aae0fc914ab8560
reviewers:
- thread:delegated-task:command%3Amcp%3Add8fe55c-f920-4ffa-8dfe-9bbeb197ce24%3Adelegate-task%3A5cdb2451-8784-4c0d-a51c-90aefbfd0194
model: null
verdict: changes
created_at: 2026-12-23T04:44:20.533Z
---

## Summary

Checked the full diff `master...c6deb8d1feba3d855d9a504e1aae0fc914ab8560` across all 25 changed files: `app/src/trees/outline.ts`, `app/src/trees/path.ts`, `app/src/app/story-trees.ts`, `app/src/app/story-tree-page.tsx`, `app/src/app/story-tree-outline.tsx`, `app/src/app/story-tree-composer.tsx`, `app/src/app/story-tree-notes.tsx`, `app/src/app/story-tree-prompt.tsx`, `app/src/app/story-tree.css`, `app/src/app/story-trees.app.test.tsx`, `app/src/trees/outline.test.ts`, `app/scripts/story-tree-trial.ts`, `DESIGN.md`, `PRODUCT.md`, `docs/rebuild/story-trees.md`, and `.atelier/missions/worldcrafter-n5hu/notes.md`. Verified that the removed map/layout files (`story-tree-layout.tsx`, `story-tree-map.tsx`, `tree-map.tsx`, `tree-map.css`, `trees/layout.ts`, `trees/layout.test.ts`) have no remaining references, and that `records.ts`, `store.ts`, `request.ts`, storage, sync, and worker files are unchanged.

Ran `bun run check` (`tsc --noEmit`, `biome check`, `bun test`), `bun run build`, and `bun run check:story-trees` in `app/`. All passed (300-piece Chrome timings: open 70 ms median / 89 ms worst, fold 17 / 17 ms, unfold 51 / 56 ms, next row 17 / 20 ms). Also ran targeted reproductions in headless Chrome against the built app and in `bun` against `createAppTrees` to test `Ctrl+Z`, focus transitions, tree renames, and concurrent edit/undo flows. Did not call a real model (out of scope) and did not visually inspect rendered PNGs directly (blocked by harness path boundary; relied on `story-tree-trial.ts` layout/visibility checks and CSS inspection).

- **Complexity:** high — full UI rebuild of `/tree/<id>` across six page/outline/composer/dialog modules, a new undo/edit/again state layer in `story-trees.ts`, rewritten stylesheet, and updated Chrome trial (~4,092 insertions, ~3,744 deletions).
- **Value:** high — directly resolves every usability failure from Sumeet's first look at story trees (file-tree outline, one piece at a time, one-press Regenerate, single dialog for model settings, icon actions, visible undo).
- **Risk of merging it:** medium — records, commands, and requests are untouched so data integrity and sync are preserved, but the page reaches writers on `/tree/<id>` and has real keyboard-undo, tree-rename undo, and edit-save edge-case bugs in normal use.

The overall direction, architecture, separation of `trees/outline.ts` from React, and 300-piece performance are strong, and the scope fits the outcome without excess. Four findings below need fixing before merge.

## Finding 1: Critical: Command/Control+Z and Escape stop working after normal editing, reading, and narrow-pane deletes

Recommendation: fix now

Breaks Done when line 5 ("Undo in the outline and Command or Control+Z take back deletes, edits and renames") and `DESIGN.md` ("Stop takes the place of the box's button, and Escape presses it").

Two causes in `app/src/app/story-tree-page.tsx` combine to break `Cmd/Ctrl+Z` and `Escape` in everyday sequences:

1. **Key handling is attached only to `<div className="story-tree-sheet">` (`story-tree-page.tsx:157-180`), while normal actions drop `document.activeElement` to `document.body`:**
   - Finishing an edit by pressing `Escape`, pressing `Cmd/Ctrl+Enter`, clicking `Done` (which has `keepFocus: true` / `onMouseDown preventDefault`, `story-tree-page.tsx:385-391`), or clicking blank reading text unmounts `<PieceEditor>` while focus is still on its `<textarea>`, resetting `document.activeElement` to `document.body`.
   - Clicking anywhere in `.tree-text` / `.tree-page` while reading (including while streaming), closing `<StoryTreePrompt>`, or dismissing a toast also puts focus on `document.body`.
   - Because `document.body` is outside `.story-tree-sheet`, pressing `Cmd/Ctrl+Z` (or `Escape` to stop streaming) never reaches the handler.

2. **`landing` forces focus into `.tree-composer textarea` whenever no outline row is focusable (`story-tree-page.tsx:125-136`):**
   - In a narrow pane (`< 760px`, where `.tree-outline` is `display: none`) or after deleting the last remaining piece in a tree (`rows` is empty), `row?.focus()` does not focus an outline row, so `landing` focuses `.tree-composer textarea`.
   - Because `story-tree-page.tsx:168` skips `Cmd/Ctrl+Z` whenever `(event.target as Element).matches("input, textarea")`, pressing `Cmd/Ctrl+Z` immediately after deleting a piece in a narrow pane or deleting the last piece does nothing. On touch devices, focusing the composer `<textarea>` after tapping Delete also opens the virtual keyboard unexpectedly.

**Reproduced in headless Chrome against `app/dist`:**
- At 1,400 px: `Edit` -> type `"EDITED "` -> `Escape` -> `Ctrl+Z` left `document.activeElement` on `BODY` and text unchanged (`"EDITED Original b"`).
- At 1,400 px: `Edit` -> type `"AGAIN "` -> click `Done` -> `Ctrl+Z` left `document.activeElement` on `BODY` and text unchanged (`"AGAIN EDITED Original b"`).
- At 600 px: click toolbar `Delete` -> `Ctrl+Z` left `document.activeElement` on `.tree-composer textarea`, piece on `a`, and the Delete toast open.
- At 1,400 px on a 1-piece tree: click toolbar `Delete` -> `Ctrl+Z` left `document.activeElement` on `.tree-composer textarea` and 0 rows.

Note when fixing: in split panes, a Plate `contenteditable` editor in another pane must keep its own `Cmd/Ctrl+Z`. Focus should land on a non-input target inside the sheet (e.g. `CURRENT_ROW` when visible, or `.story-tree-sheet` with `tabIndex={-1}` rather than the composer `<textarea>`) after edits, deletes, and dialog/toast dismissal, and any document-level fallback for `BODY` focus should check the focused pane and exclude `input`, `textarea`, `[contenteditable]`, and open `<dialog>`.

## Finding 2: Important: Renaming the story tree from the outline heading is not undoable and causes Undo to revert an earlier action

Recommendation: fix now

In `app/src/app/story-tree-outline.tsx:206-231` and `446-477`, the tree title rename button sits directly beside the outline's Undo button. However, `trees.rename(id, title)` in `app/src/app/story-trees.ts:703-712` calls `outcome({ type: "renameTree", ... })` without calling `remembers(...)`, unlike piece renaming (`trees.label`, `story-trees.ts:727-743`).

**Reproduced with `createAppTrees`:**
- Renamed piece `a` to `"Labelled"` (`undoable` = `"Undo rename"`), then called `trees.rename("t", "New Title")`, then `trees.undo("t")`.
- The tree stayed `"New Title"`, while piece `a`'s label was silently reverted to `""`. When no earlier undo exists, Undo stays disabled (`"Nothing to undo"`) right after renaming the tree.

`renameTree` in `app/src/trees/store.ts:365-379` already checks `expected`, so recording tree renames in `undos` (when `from !== null` and `to !== from`, without forcing navigation to a stale piece) preserves stale-edit safety with no command changes.

## Finding 3: Important: A failed edit save when moving to another piece fails silently

Recommendation: fix now

When the writer edits piece `a` in `<PieceEditor>` and clicks another piece `b` (an outline row, `Follows`, `What comes after`, or `VersionSwitch`), `onBlur` calls `trees.saveEdit("a")` asynchronously while `click` immediately calls `go("b")`, unmounting `<Piece key="a">`.

If `saveEdit("a")` fails (storage failure or `stale_edit` from sync / another tab), `storeEdit` (`app/src/app/story-trees.ts:996-1010`) only stores `problem` on `edits.get().get("a")`, which is rendered exclusively inside `<PieceEditor node="a">`. Once the writer is on `b`:
- `StoryTreeOutline`'s `stateOf` (`app/src/app/story-tree-outline.tsx:76-85`) checks `runs` (marking `"unsaved"` runs with a warning icon) but does not check `edits`.
- Neither `Toast` nor `Notes` reports the failed save.

The writer leaves thinking their blur-saved edit succeeded, with no visible indicator anywhere on the page until they happen to revisit `a` or try to leave the world (where `preventDeparture` blocks them without naming which piece has the failed edit). Marking pieces with failed edits in `stateOf` (e.g. `"unsaved"`) and surfacing a notice/toast when an edit save fails makes the failure visible immediately.

## Finding 4: Important: Clicking Undo or changing the prompt (`sendAgain`) races with an open edit

Recommendation: fix now

`send`, `regenerate`, and `prune` in `app/src/app/story-trees.ts` all await `saveEdits` before acting so an open `<PieceEditor>` is settled first, but `undo` (`story-trees.ts:785-800`) and `sendAgain` (`story-trees.ts:857-885`) do not:

1. **Undo vs. open edit (reproduced with `createAppTrees`):**
   - Edit piece `a` from `"Original"` to `"First"` and save (`Undo edit` is on the stack).
   - Open `Edit` on `a`, type `"Second"`, and click the outline's `Undo` button without clicking `Done` first.
   - `mousedown` blurs `<PieceEditor>` and starts `trees.saveEdit("a")` (`"First" -> "Second"`), while `click` immediately calls `trees.undo("t")`, which reads the pre-save stack top (`"First" -> "Original"`) and runs it right behind `saveEdit`.
   - `saveEdit` commits `"Second"`, then `undo` gets `stale_edit`, shows the error toast `"Not undone. It changed since you read it. Look at it again, then decide."`, and drops the `"First" -> "Original"` undo from the stack.

2. **`sendAgain` vs. open edit:**
   - Unlike `regenerate` (`story-trees.ts:832-841`), `sendAgain` (`story-trees.ts:857-885`) does not await `saveEdits(asked.tree, new Set([node]))` or refuse when `isEdited(edits.get().get(node))`.
   - On an empty piece (`old.text === ""`) with an open or failed edit in `edits`, submitting `Asked` writes a new model stream into `node` in place while `<PieceEditor>` remains open over the text and races `editNode` against any in-flight `saveEdit`.

Awaiting pending/open edit saves in `undo` (or waiting on `editSaves` before popping `undos`) and guarding `sendAgain` the same way `regenerate` does closes both races.

## Finding 5: Useful: "What was sent" is unreachable at 320 px in read-only tabs and removed trees

Recommendation: defer

`app/src/app/story-tree.css:1173-1176` hides `.tree-toolbar [data-tool="sent"]` at `@container pane (max-width: 359px)` with the comment `/* The Instructions dialog shows it too. */`. When `!writable` (read-only tab or removed tree), `<StoryTreeComposer>` and its `Instructions` button are not rendered (`app/src/app/story-tree-page.tsx:248`), leaving no way to view "Sent for this piece" on a 320 px pane even though `Regenerate`, `Edit`, and `Delete` are absent and the toolbar has room for it. Scoping that rule to writable panes (e.g. `.story-tree:has(.tree-composer) .tree-toolbar [data-tool="sent"]`) preserves read-only parity with `DESIGN.md`.

## Finding 6: Useful: Minor ARIA and focus polish in the outline, prompt dialog, and piece editor

Recommendation: defer

Three small interaction rough edges that do not block merge:
- `app/src/app/story-tree-outline.tsx:324`: `aria-expanded={below > 0 ? !folded : undefined}` sets `aria-expanded="true"` on non-foldable linear continuation rows (`foldable === false`, no fold chevron, and `ArrowLeft` jumps to parent instead of folding). Guarding on `foldable || folded` matches the row's actual behavior.
- `app/src/app/story-tree-page.tsx:257-265`: closing `<StoryTreePrompt>` (`Escape` or `Close`) unmounts the `<dialog>` without returning focus to the opener button (`Instructions` or `What was sent`), resetting focus to `document.body`.
- `app/src/app/story-tree-page.tsx:666`: `<PieceEditor>` runs `onFocus={({ target }) => target.setSelectionRange(0, 0)}`, which jumps the caret back to offset 0 whenever the writer switches away from the browser window and returns while editing.
