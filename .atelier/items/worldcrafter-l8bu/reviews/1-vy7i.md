---
schema: atelier.review
schema_version: 3
round: 1
commit: dd01fd7802114fef3f1d847c470b95a695651623
reviewers:
- thread:delegated-task:command%3Amcp%3Af5d1a5f9-f804-4c5b-a17c-f8310e95d5c5%3Adelegate-task%3Aadbeea61-d522-4306-a011-9822af4916aa
model: null
verdict: conditional
created_at: 2026-12-22T22:38:05.421Z
---

## Summary

Reviewed the full diff `master...dd01fd7802114fef3f1d847c470b95a695651623` across all 30 files against every Done when line, the lead's scope notes, and findings 1–3 of `worldcrafter-6ntl`'s review (`1-j8ao.md`):

- Verified architectural separation across `app/src/trees/layout.ts` (O(n) contour-packing layout), `app/src/app/tree-map.tsx` (generic pan/zoom/fold/ARIA tree view), `app/src/app/story-tree-map.tsx` (story tree mapping, NodeBar, RenameForm, PrunedList), and `app/src/app/story-tree-layout.tsx` + the `Arrangement` CSS block in `story-tree.css`.
- Verified `<tree>/label/<node>` record parsing, `labelNode` command, sync conflict handling (`keptEdit` / `settleCopy` / `TreeCopy`), backup/Versions/Git bundle round-trips, and version diff naming (`app/src/history/diff.ts`).
- Verified prune/undo/restore (including empty nodes, kept copies reported in `PrunedList`, stopping active runs, and refusing while unsaved edits/changed regenerate directions exist), regenerate (`startAgain`/`sendAgain`/`AgainForm`), and read-only enforcement.
- Verified all three carry-over fixes from `worldcrafter-6ntl` (`story-tree-sidebar.tsx` fold reopen, `SentRequest` reloading on `run?.requested`, and ancestor `retry` Escape/live status/scroll/open-edit guard) and their new tests in `story-trees.app.test.tsx`.
- Checked `.atelier/missions/worldcrafter-n5hu/notes.md`, `DESIGN.md`, `PRODUCT.md`, `AGENTS.md`, and `docs/rebuild/story-trees.md` against the implementation; confirmed no live model calls exist in tests or scripts.
- Ran `cd app && bun run check` (`tsc --noEmit`, `biome check` across 490 files, and `bun test`: 4,575 passed, 0 failed across 176 files).
- Ran `cd app && bun run build`, `bun run check:first-prose` (PASS), and `bun run check:story-trees` (failed 2/2 times as committed due to concurrent Chrome startup — see Finding 1; passed cleanly across 320, 860, and 1,400px with 300-node timings of 68–93ms median open, 17ms/frame pan, 7–15ms fold, 31–41ms unfold when widths were run sequentially, and inspected screenshots at all three widths plus the 300-node tree).
- Could not check: physical mobile devices, Safari, or a live screen reader.

### Sizing

- **Complexity:** high — introduces the O(n) tree layout engine, generic pan/zoom/fold ARIA tree canvas, node labels as a new synced record kind, prune/restore/regenerate workflows, and a Chrome browser trial harness, kept cleanly separated by concern.
- **Value:** high — delivers the whole-tree canvas, prune/restore, regenerate, and node naming required before Sumeet's trial.
- **Risk of merging it:** low — tree records remain isolated in `treeRecords`, pruning and regenerating are non-destructive, and layout/view/arrangement boundaries make trial changes cheap.

Value justifies the scope; no shrink or reject warranted. Approving conditionally on the two localized fixes below.

## Finding 1: Important: `bun run check:story-trees` fails under concurrent Chrome startup

Recommendation: fix now

**Done when line:** "Trials at 320, 860 and 1,400 pixels pass. `DESIGN.md` describes the view, and `cd app && bun run check` passes." (Also documented in `AGENTS.md` as the script to run after layout or input changes.)

In `app/scripts/story-tree-trial.ts` (lines 560–564), the 320, 860, and 1,400px browser trials launch three headless Chrome instances concurrently with `Promise.allSettled([320, 860, 1400].map((width) => tryAt(origin, width)))`. Running `cd app && bun run check:story-trees` failed 2 out of 2 runs on this machine:

- Run 1: `FAIL: Error: timed out waiting for the app` (at 860px).
- Run 2: `FAIL: Error: timed out waiting for the new branch` (at 320px and 1,400px) and `FAIL: Error: timed out waiting for the app` (at 860px).

Capturing Chrome's stderr during the 3-way parallel launch reproduces IndexedDB/LevelDB failures (`IndexedDB Write Error: CREATE_ITERATOR` / `Storage open demiurge:world-registry failed: Internal error`) and stalled boot. Running the three widths sequentially in a `for (const width of [320, 860, 1400])` loop (as `app/scripts/first-prose.ts` already does) takes ~27s total and passed cleanly across 320, 860, and 1,400px.

**Condition to merge:** Change `app/scripts/story-tree-trial.ts` to run the `[320, 860, 1400]` trials sequentially (still catching per-width errors so all widths report) and verify `cd app && bun run check:story-trees` passes.

## Finding 2: Important: Unclosed Rename state survives moving to another node and steals focus on return

Recommendation: fix now

In `app/src/app/story-tree-map.tsx` (`StoryTreeMap`), `const [renaming, setRenaming] = useState<string | null>(null)` is only cleared when the writer submits `Save name`, clicks `Cancel`, or presses `Escape` inside `RenameForm`. Moving to another node while `RenameForm` is open — by clicking another box in the tree, moving with arrow keys, or switching branches in the text pane (`BranchSwitch`, `Onward`, `Branch from here`) — hides `RenameForm` (because `renaming === node.id` becomes `false`) without clearing `renaming`.

If the writer later returns to that node, or walks past it with arrow keys in the tree map, `renaming === node.id` becomes `true` again: `RenameForm` unexpectedly re-mounts in place of `NodeBar` with `autoFocus`, stealing keyboard focus into the rename `<input>` and breaking arrow-key navigation through the tree until the writer notices and cancels.

**Condition to merge:** Clear `renaming` in `StoryTreeMap` whenever the current node changes away from `renaming` (covering map navigation, keyboard navigation, and path navigation), and add a test in `app/src/app/story-trees.app.test.tsx` verifying that opening Rename, navigating to another node, and returning leaves `RenameForm` closed and keeps focus on the tree box.
