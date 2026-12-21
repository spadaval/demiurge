---
schema: atelier.review
schema_version: 3
round: 1
commit: e63f030224c742411c4c69b4e6ad50ef7c0488d5
reviewers:
- thread:delegated-task:command%3Amcp%3A313fd7be-85bd-410b-bcbb-286c9221b97c%3Adelegate-task%3A339b0f25-1da6-4ba3-a765-6d7a57271f69
model: gemini-4-neon
verdict: changes
created_at: 2026-12-21T02:42:19.642Z
---

## Summary

- **Complexity:** high — adds a Trash service, Trash sheet/confirm/notice views, an editor suspension plugin, a multi-pane/held-session removal guard, and a wiki-migration fix across 32 files (+3,100 / -204 lines).
- **Value:** high — directly delivers the mission outcome of safely moving scenes, articles, and loose drafts to Trash and restoring them without exposing removed prose in Drafts.
- **Risk of merging it:** medium — changes the core removal guard, editor mutation pipeline, and startup migration; underlying records are kept by per-identity markers, but bugs in editor holds or refusal recovery can block editing or mislead writers in normal use.

Checked the full diff (`master...e63f030224c742411c4c69b4e6ad50ef7c0488d5`), surrounding store/workspace/UI code (`story/store.ts`, `story/trash.ts`, `story/commands.ts`, `story/wiki.ts`, `workspace/workspace.ts`, `workspace/document-session.ts`, `app/bible.ts`, `app/articles.ts`, `app/article-drafts.ts`, `app/title-drafts.ts`, `app/page-field.ts`, `app/inspector.tsx`, `app/pages.tsx`, `app/article.tsx`, `app/rail.tsx`, `app/wiki-tree.tsx`, `app/styles.css`, `PRODUCT.md`, `DESIGN.md`), and ran `bun run check` in `app/` (`tsc --noEmit`, `biome check`, and 2,562 tests across 132 files passed). Reproduced the post-removal hold lockout against `createAppServices` and `createWorkspace` using an in-memory script. Could not check physical phones, live sync servers, or deployed service workers; visual density and mobile prominence were checked from CSS rules and tests only.

The core architecture is solid: per-identity markers, active-story filtering, stale-list and missing-owner checks, `SuspendPlugin` + pre-commit flush + rollback without closing tabs, and the `migrateWorldEntries` fix all match the goal and scope cleanly. Two issues need fixing before merge, plus one minor deferred edge case.

## Finding 1: Important: Post-removal hold locks an item permanently if refresh fails and restore arrives outside trash.restore

Recommendation: fix now

In `app/src/app/trash.ts` (`hold().committed()`, lines 359–368):

```ts
const check = () => {
  const state = bible.state.get();
  if (state.kind !== "ready") return;
  if (inTrash(state.story, target)) self.releaseViews();
  else if (!views) self.release();
};
```

If the post-removal `bible.refresh()` fails (a failure mode explicitly modeled and tested by this change), `bible.state` keeps the pre-removal story and `views` stays `true`. If the record is then restored outside `trash.restore` — via remote sync, another tab, or an agent/direct `restore*` command — and a subsequent `bible.refresh()` succeeds, `bible.state` transitions directly to a `ready` story where `inTrash(state.story, target)` is `false`. Because `views` is still `true`, neither branch runs: `releaseViews()` and `release()` are never called.

Reproduced against `createAppServices` + `createWorkspace` with a failed post-marker `storyRecords.list()`, followed by `executeStoryCommand(memory, { type: "restoreActor", id: "mara" })` and `services.bible.refresh()`:
- `services.trash.suspended.get()` permanently kept `["doc-mara", "article:actor:mara"]` even though `mara` was active in `bible.state`.
- The held editor remained suspended (`isEditorSuspended === true`) and dropped all typing, and title/summary/prose views stayed read-only (`"Moving to Trash. Nothing more can be written here."`).
- Because `workspace.loaded.subscribe(sweep)` was never unsubscribed, releasing the old hold and opening a brand-new `workspace.commands.openDocument("doc-mara")` session immediately suspended the new session's editor as well, locking the restored record for the rest of the tab's lifetime until reload.

Track whether a `bible.refresh()` started after commit has completed (or observe a post-commit `ready` reading) so that a post-commit `ready` state with `!inTrash(state.story, target)` calls `self.release()` even when `views` never saw `inTrash === true`.

## Finding 2: Important: Refusal blocker actions give no feedback or error when saving or discarding a closed article's summary

Recommendation: fix now

In `app/src/app/trash-page.tsx` (`BlockerActions`, lines 215–250, and `TrashConfirm`, lines 257–345), when removal is refused because of a pending/failed summary save or edited title (such as removing an article from the Wiki tree or document tab after its sheet closed, Done when line 3), `TrashConfirm` renders static `problem.blockers` buttons (`Save summary`, `Discard summary`, `Discard edited title`) without subscribing to `articles.summary(blocker.subject).state` or `titleDrafts.of(blocker.key).state`:

- Clicking `Save summary` neither shows a saving state nor disables duplicate clicks while saving, and **if the retry fails again, `draft.state.problem` is never shown anywhere** because the article sheet is closed — the click produces zero visible response.
- Clicking `Save summary` (on success), `Discard summary`, or `Discard edited title` leaves the `"Not moved. Save or discard its unfinished summary first."` (or title) alert and all blocker buttons on screen unchanged until the writer guesses to click `Try again`.

Subscribe `BlockerActions` (or `TrashConfirm`) to the blocker's store so `Save summary` shows saving state and surfaces any save failure inline, and settled blockers clear/update visibly once saved or discarded.

## Finding 3: Useful: Pressing Escape during an in-flight Wiki tree removal unmounts TrashConfirm

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in cb860af. Escape stays inside the pending confirmation and the regression verifies focus and retry after rollback. Checked in 2-pgus.

In `app/src/app/trash-page.tsx` (lines 292–302), `TrashConfirm`'s `onKeyDown` only calls `event.stopPropagation()` when `!pending`. Inside `WikiTree` (`app/src/app/wiki-tree.tsx`, lines 343–353), the outer `<fieldset>` `onKeyDown` checks `WikiTree`'s own `pending` state, which remains `false` while `TrashConfirm` runs `trash.remove`. Pressing `Escape` while a Wiki-tree removal is in flight therefore bubbles to `WikiTree`, calls `change(null)`, and unmounts `TrashConfirm` mid-removal, losing any rollback error message, blocker actions, and focus target if the removal fails.

Always call `event.preventDefault()` and `event.stopPropagation()` on non-composing `Escape` inside `TrashConfirm`, gating only `onCancel()` on `!pending`.
