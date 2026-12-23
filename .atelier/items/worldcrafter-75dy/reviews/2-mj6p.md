---
schema: atelier.review
schema_version: 3
round: 2
commit: eb52921e1234f2ba02310814f0032e0ee374f7c0
reviewers:
- thread:delegated-task:command%3Amcp%3A360599df-e3cf-4b53-95f7-6814b9d7eebf%3Adelegate-task%3A83161bfa-9f1e-4110-a58f-8462cd20302e
model: null
verdict: approve
created_at: 2026-12-23T04:56:31.616Z
---

## Summary

Reviewed the round-2 changes (`640528c1..eb52921e`: commits `f0627133` and `bdcddfa1`) alongside the full branch diff against `master` across `story-tree-page.tsx`, `story-trees.ts`, `story-tree-outline.tsx`, `story-tree-composer.tsx`, `story-tree-prompt.tsx`, `story-tree-notes.tsx`, `story-tree.css`, `trees/outline.ts`, `trees/path.ts`, `story-trees.app.test.tsx`, `story-tree-trial.ts`, and `DESIGN.md`. Also confirmed that round 1's deferred suggestions (read-only 320px "What was sent" access, `aria-expanded` on linear rows, dialog focus restoration via `useLayoutEffect`, and preserving `<PieceEditor>` caret on window refocus) were addressed cleanly alongside the four required fixes and the button-labeling refinements in `f0627133`.

Ran `bun run check` (`tsc --noEmit`, `biome check`, `bun test`), `bun run build`, and `bun run check:story-trees` in `app/`; all passed (300-piece Chrome timings: open 82 ms median / 119 ms worst, fold 17 / 17 ms, unfold 53 / 73 ms, go to the next row 17 / 19 ms). Also ran targeted headless Chrome reproductions against `app/dist` covering every round-1 keyboard/focus failure, modal `<dialog>` `Ctrl+Z` / `Escape` isolation while streaming and with an active undo stack, narrow-pane (600px) and last-piece deletes, and 320px toolbar layout with both `VersionSwitch` and `.tree-toolbar-undo` visible simultaneously (320px scrollWidth, all buttons 38x44px inside bounds). Did not call a real model (out of scope) and did not visually inspect rendered PNGs directly (relied on `story-tree-trial.ts` and DOM geometry checks in Chrome).

All four round-1 findings are fixed and verified, and no new blocking issues were found.

## Finding 1: Critical: Command/Control+Z and Escape stop working after normal editing, reading, and narrow-pane deletes
Recommendation: fix now
Was: 1-kso0.1
Response: fixed in bdcddfa1e5468d8b918994cdaa5bd7314fafc9d2
Now: fixed

Verified in headless Chrome against `app/dist`: `Edit -> Escape -> Ctrl+Z`, `Edit -> Done -> Ctrl+Z`, `Edit -> click .tree-page -> Ctrl+Z`, 600px `Delete -> Ctrl+Z`, last-piece `Delete -> Ctrl+Z`, and `streaming -> click .tree-text -> Escape` all work. Focus lands on `.tree-page` (`tabIndex={-1}`) rather than the composer textarea when no outline row is focusable, and `StoryTreePrompt`'s `<dialog>` still prevents `Ctrl+Z` and `Escape` from leaking through to the document listener.

## Finding 2: Important: Renaming the story tree from the outline heading is not undoable and causes Undo to revert an earlier action
Recommendation: fix now
Was: 1-kso0.2
Response: fixed in d7c4c90dda8283bd227729f8fb9c3e4fe5f89536
Now: fixed

Verified in `app/src/app/story-trees.ts` (`rename` records `Undo rename` with `expected: to` when `from !== null` and omits `place` so undo does not navigate away) and covered by `story-trees.app.test.tsx`.

## Finding 3: Important: A failed edit save when moving to another piece fails silently
Recommendation: fix now
Was: 1-kso0.3
Response: fixed in fc9c7e356a80281de506ffc48a3d3ffe2e1c7750
Now: fixed

Verified in `app/src/app/story-tree-outline.tsx` (`stateOf` marks pieces with `edit?.problem` as `"unsaved"`) and `app/src/app/story-tree-page.tsx` (`Notes` surfaces a `role="alert"` notice with a `"Go to it"` link on every other piece), covered by `story-trees.app.test.tsx`.

## Finding 4: Important: Clicking Undo or changing the prompt (`sendAgain`) races with an open edit
Recommendation: fix now
Was: 1-kso0.4
Response: fixed in 8ce2e6fa81f9617a9cd56603c9e5818dbaac3065
Now: fixed

Verified in `app/src/app/story-trees.ts`: `undo` awaits `saveEdits(id, () => true)` before reading the undo stack and refuses with `EDIT_UNSAVED` if `last.edited` still has an unsaved edit; `sendAgain` awaits `saveEdits(id, (each) => each === node)` and checks both `writing.has(node)` and `isEdited(edits.get().get(node))` before overwriting or branching, covered by `story-trees.app.test.tsx`.
