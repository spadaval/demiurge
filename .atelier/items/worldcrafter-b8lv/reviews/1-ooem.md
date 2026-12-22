---
schema: atelier.review
schema_version: 3
round: 1
commit: 40b5893345d4430d075d9fd7a2d1a0ee6d2650cc
reviewers:
- thread:delegated-task:command%3Amcp%3A354ebab4-9066-4e80-b4e2-ee427693359d%3Adelegate-task%3A6fa20baf-b92e-48c0-849a-0d17426ae15f
model: null
verdict: changes
created_at: 2026-12-22T00:09:49.212Z
---

## Summary

Reviewed `master...40b5893345d4430d075d9fd7a2d1a0ee6d2650cc` across `app/src/app/find-dialog.tsx`, `app/src/app/find-focus.ts`, `app/src/app/find.css`, `app/src/app/shell.tsx`, `app/src/editor/document-editor.ts`, `app/src/app/find-dialog.app.test.tsx`, `app/src/app/fixtures/find-input.tsx`, `docs/rebuild/find.md`, `PRODUCT.md`, and `DESIGN.md`, alongside the Find service (`app/src/workspace/find.ts`), writing service (`app/src/workspace/writing.ts`), tab/pane state (`app/src/workspace/tabs.ts`), and mission decisions (`worldcrafter-ey1n`).

Ran focused Bun test suites (`src/find/text.test.ts`, `src/workspace/find.test.ts`, `src/app/find-dialog.app.test.tsx`, `src/app/panes.app.test.tsx`, `src/editor/input-selection.test.ts` — 128 tests across 5 files passed) and executed targeted Happy DOM probes reproducing open-beside across pinned, preview, split-pane, and reader states, Back/Forward history, unfocused-pane Find button clicks, and `IS_NODE_MAP_DIRTY` behavior during cancel restoration. Could not verify real Chromium layout/44px touch geometry, 320px overflow, native `<dialog>` focus trapping, real IME/browser selection scheduling, physical phones, or Safari (as noted in the item's integration limits).

### Size and Verdict

- **Complexity:** medium — adds a workspace modal dialog, a Slate selection capture/restore helper, responsive styles, and shell/editor wiring across existing router, pane, and Find service boundaries.
- **Value:** high — directly delivers the mission outcome for offline keyboard and phone search with safe result activation and selection-preserving cancel.
- **Risk of merging it:** medium — wired into global capture shortcuts and workspace navigation for all writers and readers; the open-beside bug below disrupts visible pane layouts in normal desktop use, though it loses no stored writing and is cheap to fix.

Worth building without shrinking or rejecting scope; requesting changes for one Critical navigation defect.

## Finding 1: Critical: Opening a Find result beside clobbers the invoking pane and duplicates the target in both panes

Recommendation: fix now

**Done when line broken:** "Follow workspace navigation for preview, pinned tabs, Back, Forward and opening beside when space permits."

In `app/src/app/find-dialog.tsx:206-214`, the activation callback runs `void navigate(tabRoute(tab))` and `close(false)` (which calls `flushSync(() => setInvocation(null))`) before calling `latestBeside.current?.open(tab, { paneId, same: !side })`. When `side` is `true` (Command/Control+Enter, modified result click, or `Open beside`) and space permits opening a second pane or targeting an adjacent pane:

1. `navigate(tabRoute(tab))` updates the router location while `paneId` is still focused and `stateTab` still holds the invoking pane's page.
2. `close(false)` flushes React via `flushSync`, running `useUrlSync` (`app/src/app/shell.tsx:289-302`), which sees `urlTab !== stateTab` and calls `workspace.commands.showTab(tab)` in the invoking pane.
3. `latestBeside.current?.open(tab, { paneId, same: false })` then opens a second copy of `tab` in the side pane.

Reproduced at 1400px in mounted Happy DOM probes:

- Single pane (`p1`) on preview `/overview` -> `Ctrl+Enter` on `Storm season` (`ten`): `p1` replaces `/overview` with `ten` and `p2` also opens `ten`; `/overview` is wiped from `p1`.
- Single pane (`p1`) with pinned `/doc/ten` -> `Ctrl+Enter` on `Fiore` (`sheet:world/entity:wiki`): `p1` adds `sheet:world/entity:wiki` and switches away from `/doc/ten`, while `p2` also opens `sheet:world/entity:wiki`.
- Split panes (`p1` on `/doc/ten`, `p2` focused on `Fiore`) -> `Ctrl+Enter` on `Loose needle` (`draft`): `p2` replaces `Fiore` with `draft` and `p1` also opens `draft`.
- Reader on `/doc/ten` -> `Ctrl+click` on `Loose needle` (`draft`): both `p1` and `p2` end up on `draft`.

`app/src/app/find-dialog.app.test.tsx:615-646` missed this because it only asserted `panes.length === 2` after `Ctrl+Enter`, without checking that `panes[0]` retained `/overview`; the next `choose("Fiore")` replaced `panes[1]`'s preview, so `mergePanes(state).open.length` still happened to be `2`.

Fix the activation sequence so opening beside leaves the invoking pane's active, preview, and pinned tabs untouched while opening the result in the side pane (matching workspace beside rules and preserving Back/Forward behavior for same-pane and narrow/merged opens). Update `docs/rebuild/find.md:183` if the callback ordering note changes, and add assertions checking both panes' tabs after opening beside from preview, pinned, and split-pane states.

## Finding 2: Useful: `findReturnFocus().release(true)` dirties `IS_NODE_MAP_DIRTY` before checking it

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in c19c8e04 and verified independently in 2-1ljx and Chromium. Escape restored both endpoints of the backward selection immediately at all three widths even after the editor selection changed or cleared.

In `app/src/app/find-focus.ts:57-70`, `release(true)` calls `editor.tf.select(current)` before checking `IS_NODE_MAP_DIRTY.get(key)`. In `slate-dom`, `set_selection` marks `IS_NODE_MAP_DIRTY` dirty whenever `editor.selection` actually changes. If an intervening operation changed or cleared `editor.selection` while Find was open (the case `held = editor.api.rangeRef(range)` is meant to handle), line 58 sets `IS_NODE_MAP_DIRTY` to `true`, causing line 65 to skip synchronous `document.getSelection()?.setBaseAndExtent(...anchor, ...focus)` (reproduced by deselecting `editor` while Find was open: `selection.rangeCount` was `0` immediately after Escape until React's subsequent render restored it). Reading `IS_NODE_MAP_DIRTY.get(key)` before `editor.tf.select(current)` preserves the dirty-DOM guard for unrendered node edits without letting a selection-only update suppress synchronous endpoint restoration.

## Finding 3: Useful: Clicking an unfocused pane's `.find-trigger` without prior pointerdown/focus targets the previously focused pane

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in c19c8e04 and 4f06bf54. Reviews 2-1ljx and 3-4jy1 and Chromium verified virtual clicks open in their own pane. Back and Forward also worked when the result matched the other pane’s URL.

`FindButton` (`app/src/app/find-dialog.tsx:24-37`) is rendered inside `PaneIdContext` (`app/src/app/shell.tsx:753,773`) but does not pass its pane ID to `OpenFind`; `FindDialog` (`app/src/app/find-dialog.tsx:142`) reads `workspace.tabs.get().activePaneId` instead. Pointer clicks and keyboard focus update `activePaneId` via the pane's capture handlers first, so normal mouse/keyboard use works, but a synthetic or assistive-technology virtual click on pane 1's Find button while pane 2 is focused opens results in pane 2 (reproduced in Happy DOM). Passing `useContext(PaneIdContext)` from `FindButton` to `OpenFind` binds each button directly to its own pane.
