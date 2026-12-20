---
schema: atelier.review
schema_version: 3
round: 1
commit: 885772e00469c54ea8d32075f64b160a960c8e6f
reviewers:
- thread:delegated-task:command%3Amcp%3Ab439809a-7274-4712-ad9d-da53e2a457a5%3Adelegate-task%3A15ce4639-ffa0-4acb-b120-f845f8a9a82c
model: null
verdict: changes
created_at: 2026-12-20T01:57:26.112Z
---

## Summary

I reviewed `git diff master...885772e00469c54ea8d32075f64b160a960c8e6f` across all six changed files (`app/src/app/wiki-tree.tsx`, `app/src/app/rail.tsx`, `app/src/app/styles.css`, `app/src/app/wiki-tree.app.test.tsx`, `DESIGN.md`, and `.atelier/items/worldcrafter-i17c/item.md`) alongside surrounding code (`app/src/app/drag.ts`, `app/src/app/bible.ts`, `app/src/app/shell.tsx`, `app/src/app/sidebar.ts`, `app/src/story/wiki.ts`, `app/src/story/commands.ts`, and `app/src/story/store.ts`).

I ran the full check suite (`bun run check` in `app/`: `tsc --noEmit`, `biome check` across 326 files, and `bun test` with 2,171 passing tests and 0 failures) and exercised additional DOM scenarios against the real app in happy-dom (global destination auto-following and sticking once chosen, custom-folder default kind `note`, empty-folder cancel focus, real vs. no-op rename focus, move into folded folder, and folder deletion focus). I did not run a live Chromium/touch-device pass myself; visual/CSS checks are from inspecting the rules and computed behavior.

### Sizing

- **Complexity:** medium — reworks `WikiTree`'s interaction model, inline tools/forms, sticky root drag target, and post-write focus management inside one UI area with no storage or story-schema changes.
- **Value:** high — directly delivers the goal: visible creation destinations, folder-scoped creation with sensible defaults, labeled text actions instead of icon-only buttons, and clearer drag/keyboard moves.
- **Risk of merging it:** low — UI-only changes over existing validated story commands; failures are visible and cheap to undo, with no persistent-format risk.

The value outweighs the complexity and risk. One real focus bug in the new post-write focus latch needs a small fix before merging.

## Finding 1: Important: Submitting an unchanged rename drops focus and steals focus on the next unrelated bible write

Recommendation: fix now

In `app/src/app/wiki-tree.tsx`, `RenameForm` initializes with the current name and keeps the `Rename` submit button enabled, so pressing Enter without changing the name (or after only adding/removing spaces) submits a rename command with the existing value. In `app/src/story/store.ts` (`saveNow`, line 450), a command that produces zero record writes returns `okAsync` with `changes: []` without calling `storage.batch`, so `watchStoryWrites` never triggers `bible.refresh()` and `story` retains the same object reference.

Because `run()` (`wiki-tree.tsx`, lines 305-324) unconditionally calls `focusAfterWrite(targetKey(mode.target))` with `before: story`, the effect at lines 207-214 stays blocked on `focus.before === story`. Two problems result in normal keyboard use:

1. Immediately after closing the rename form, focus falls to `document.body` instead of returning to the row.
2. `focus` remains latched indefinitely until the next unrelated story-bible write (such as adding a scene, adding a character/motivation in Cast & motivations, sync, or an agent edit), at which point the effect fires and steals focus from whatever the writer is working on back to that sidebar row.

Reproduced against the rendered app in happy-dom: clicking `More` -> `Rename` -> `Rename` on `Places` left `document.activeElement` on `BODY`; after focusing `.overview-link` and executing an unrelated `addActor` command, `document.activeElement` jumped to `.wiki-name` (`Places`).

Fix: only wait for a refreshed `story` when the executed command actually wrote records (`result.value.changes.length > 0`; otherwise use `before: null` so focus restores immediately on the next commit), and clear `focus` when `Home`'s `newArticle` effect opens the form (lines 254-266). Add a regression test in `wiki-tree.app.test.tsx`.

## Finding 2: Useful: Deleting a folder or article drops focus to `document.body`

Recommendation: defer
Dropped by 9473af46-af10-48d7-9ca7-ef92ea6840e3: Fixed in 342befa and verified in round 2. Deletion focuses the parent folder or the wiki toolbar.

When deleting a folder (`wiki-tree.tsx`, lines 806-810), `run()` sets `focusAfterWrite(targetKey(mode.target))`; after the row is removed from the DOM, both `row` and `trigger.current` (the deleted row's `More` or folder button) are detached, so `.focus()` is a no-op and focus falls to `document.body`. Deleting an article (`remove`, lines 387-417) similarly calls `setMode(null)` without moving focus. This predates the change, so it does not need to block merge, but falling back to a connected element in `.wiki` (such as the parent folder or the toolbar's `New article` button) when `row` and `trigger.current` are gone would keep keyboard navigation inside the tree.

## Finding 3: Useful: Folder-scoped creation buttons share generic accessible names with the top toolbar

Recommendation: defer
Dropped by 9473af46-af10-48d7-9ca7-ef92ea6840e3: Fixed in 342befa and verified in round 2. Folder creation controls now name their destination for screen readers.

When `.wiki-tools` is open on a folder (`wiki-tree.tsx`, lines 756-759), `CreateButtons` renders `New article` and `New folder` without the folder name in `aria-label`, unlike the adjacent `Rename`, `Move`, and `Delete` buttons (`aria-label="${label} ${targetName(target)}"`). Adding `aria-label` such as `New article in ${name}` / `New folder in ${name}` when `inside !== null` would distinguish them from the top `.wiki-toolbar` buttons for screen-reader users without changing the visible labels.
