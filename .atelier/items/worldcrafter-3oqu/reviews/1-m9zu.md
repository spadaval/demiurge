---
schema: atelier.review
schema_version: 3
round: 1
commit: 302701bdce011fc438f053fa4943b2b793e3464e
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A2d127f0f-b1cf-4ea2-9071-44fcd8def73e
model: null
verdict: changes
created_at: 2026-12-20T13:58:34.190Z
---

## Summary

Reviewed the full diff `master...302701bdce011fc438f053fa4943b2b793e3464e` across all 21 changed files, plus surrounding integration points (`app/src/app/history-control.tsx`, `app/src/app/history-dialog.tsx`, `app/src/app/main.tsx`, `app/src/app/rail.tsx`, `app/src/app/bible.ts`, `app/src/app/view-icons.tsx`, `app/src/app/drag.ts`, `app/src/story/wiki.ts`, `app/src/story/commands.ts`, and `app/src/app/world-home.app.test.tsx`) against the goal, scope, and all five Done when lines. Ran `bun run check` in `app/` (`tsc --noEmit`, `biome check`, and `bun test`: 2,476 tests across 129 files, 228,656 assertions, 0 failures) and verified TanStack Router search-parameter round-tripping for legacy folder IDs. Did not run live Chromium visual/touch geometry trials (noted as belonging to the mission lead in the report).

### Size

- **Complexity:** medium — introduces the `/folder` route and sheet, a `folders` draft/creation service, a shared `page-field`/`PageFieldEditor` extraction with World home, and split sidebar disclosure/link controls.
- **Value:** high — the mission outcome requires Wiki folders to open as browsable, editable collection sheets without sacrificing sidebar disclosure, drag, or actions.
- **Risk of merging it:** medium — touches folder editing, shared World home fields, sidebar tree controls, and departure guards; most regressions are visible and cheap to undo, but missing checkout/unload guards and orphaned deleted-folder drafts can silently lose edits or block leaving the world.

The value justifies the change; no scope shrink or rejection is needed, but two guard/lifecycle gaps should be fixed before merge.

## Finding 1: Important: Unfinished folder fields do not guard version checkout or browser unload

Recommendation: fix now

`services.ts:203` wires `folders.hasPending()` into `appUpdate.addGuard`, but `folders.hasPending()` is missing from the other two places where `home.hasPending()` guards explicit-save page fields:

1. **Version checkout (`app/src/app/history-control.tsx:26-37`):** `preventSwitch(services)` checks `generating(services)`, `services.home.hasPending()`, `services.titleDrafts.hasPending()`, and `talk.unsent`, but does not check `services.folders.hasPending()`. This directly contradicts the documentation added in this change (`PRODUCT.md:106`, `DESIGN.md:551`, and `DESIGN.md:575`, which state that folder fields guard version checkout before and after its checkpoint). In normal use, a writer with unsaved or failed-save folder edits (or a held folder write/creation) can switch versions in the Versions dialog, which reloads the world and discards those edits.
2. **Browser tab close/reload (`app/src/app/main.tsx:260-266`):** the `beforeunload` handler checks `if (!workspace.hasUnsavedChanges() && !services.home.hasPending()) return;` and omits `!services.folders.hasPending()`. Reloading or closing the browser tab with unfinished or failed-save folder fields gives no warning and silently drops them.

Wire `services.folders.hasPending()` into both `preventSwitch` and `beforeunload`, and cover `preventSwitch` in `folder-page.app.test.tsx` (as `world-home.app.test.tsx` and `sidebar.app.test.tsx` do for World home).

## Finding 2: Important: Closing a deleted folder's tab (or deleting a closed folder with a draft) permanently traps world departure

Recommendation: fix now

`folders.ts` keeps per-folder drafts in a session-long `Map`, and the only UI control that calls `folders.discard(id)` is the `Discard folder edits` button rendered on `FolderPage` (`app/src/app/folder-page.tsx:192-203`). Neither `TabStrip.closeSheet` (`app/src/app/shell.tsx:931-942`) nor `folders.ts` clears a deleted folder's draft when its tab is no longer open.

In normal use, if a writer edits a folder's name or description without saving (including right after creating an `Untitled folder`), deletes the folder via `Delete folder` or the sidebar's `More -> Delete`, and closes the resulting `"Missing folder"` tab (or deletes a folder whose tab was already closed), the folder disappears from the sidebar, World home, and all tabs, yet `folders.hasPending()` stays `true` for the rest of the session. Every subsequent attempt to switch worlds, create/import/remove a world, apply an update (and, once Finding 1 is fixed, switch versions) is permanently refused with `"Save or discard unfinished folder fields before leaving this world."` with no reachable UI to discard the orphaned draft.

Discard drafts for a folder that no longer exists in `story.folders` once it is no longer open in any pane (for example when closing the last tab for a missing folder, or on bible refresh when the deleted folder has no open tab), while keeping the recovery `Discard folder edits` button whenever the `"This folder is unavailable."` sheet remains open.

## Finding 3: Useful: `page-field.ts` `observe()` is unreachable after a failed refresh, leaving confirmed writes dirty

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 0c02dd1 and verified in 2-nh17. A matching read after a failed refresh clears a saved field while newer typing stays pending.

When `createPageField` was extracted from `world-home.ts`, `save()` changed `dirty` from `result.isErr() || newer` to `result.isErr() || !result.value || newer` (`app/src/app/page-field.ts:43`). Because `observe()` only discards when `!state.get().dirty && !state.get().saving` (`app/src/app/page-field.ts:32`), and `text` is now only non-null while `dirty` or `saving` is `true`, `observe()` is dead code. After a successful write whose `bible.refresh()` failed, clicking `Try again` refreshes the story with the saved value, yet the field stays `dirty` with Save/Discard buttons and continues blocking departure until the user clicks Save a second time (or Discard). Tracking an unconfirmed-refresh state separately from `dirty` would let `hasPending()` block until confirmed while allowing `observe()` to clear automatically on a successful refresh.

## Finding 4: Useful: Folder tabs display the Talk `MessagesSquare` icon in the tab strip

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 0c02dd1 and verified in 2-nh17. The tab renders a folder icon with regression coverage in folder-page.app.test.tsx.

`TabIcon` in `app/src/app/view-icons.tsx:24-42` falls through to `isSheetTab(tab) ? MessagesSquare : FileText` for sheet tabs that are not Settings, Overview, World, or Scratchpad. Because `folderTab(id)` is `sheet:folder/<id>`, every open Wiki folder tab shows the chat-bubbles Talk icon instead of a folder icon (e.g., `Folder` from `lucide-react`).

## Finding 5: Useful: World home renders an empty "Wiki folders" section when a world has no folders

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 0c02dd1 and verified in 2-nh17. The World home test removes the last folder and checks the empty list is gone.

In `app/src/app/world-home-page.tsx:262-276`, the `Wiki folders` section renders unconditionally whenever `story && readProblem === null`, leaving a bare `Wiki folders` heading above an empty `<ul className="home-list">` if all folders have been deleted. Hiding the section when `wikiTree(story).folders.length === 0` (or rendering an empty-state caption matching the neighboring sections) would avoid an empty list.
