---
schema: atelier.review
schema_version: 3
round: 1
commit: fb8da46637b9c83b7374c14828536ed3f9c6ed7a
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Acba0e1e3-3343-49fe-99a6-0af34695d6d5
model: null
verdict: changes
created_at: 2026-12-20T14:37:02.616Z
---

## Summary

Reviewed `master...fb8da46637b9c83b7374c14828536ed3f9c6ed7a` (21 files) against the Goal, Done-when checklist, and Scope of `worldcrafter-z98y`. Read the full implementation and test diffs across `articles.ts`, `article-create.tsx`, `article.tsx`, `wiki-model.ts`, `wiki-tree.tsx`, `folder-page.tsx`, `world-home-page.tsx`, `inspector.tsx`, `page-field.ts`, `services.ts`, `shell.tsx`, `sidebar.ts`, `styles.css`, `DESIGN.md`, `PRODUCT.md`, and the updated app test suites, plus surrounding command, store, bible, and workspace tab contracts.

Ran `atelier check`, `git diff --check master...fb8da46637b9c83b7374c14828536ed3f9c6ed7a`, targeted Bun tests (`article.app.test.tsx`, `folder-page.app.test.tsx`, `sidebar.app.test.tsx`, `wiki-tree.app.test.tsx` — 100/100 passing), full `bun run check` in `app` (`tsc --noEmit`, Biome across 371 files, and 2,496/2,496 tests across 129 files passing), and standalone Bun reproductions against `createAppServices` for the parked-creation and departed-reopen cases below.

Did not run live Chromium geometry, real phone touch input, IndexedDB scheduling, or live sync (same limits noted in the report).

- **Complexity:** medium — adds a shared `createArticles` controller, `ArticleCreateActions`/`ArticleSummary` UI, and `wiki-model` helpers wired into workspace tabs, bible refresh, reload/departure/checkout guards, and merge/trash recovery across four entry points.
- **Value:** high — the outcome directly requires one-action character/article creation on a kept sheet with immediate title typing, summary editing, and preserved authored metadata.
- **Risk of merging it:** medium — affects every article and character creation entry point and summary editor; failures are visible and reversible, but the parked-creation shortcut below silently hijacks or blocks later article creation after departure or deletion.

Most of the change is solid: all ten kinds, explicit root vs. default/folder filing, moved/missing folder checks, lazy prose, first-link held/failed refresh persistence, metadata/redirect/hidden-link preservation on summary edits, reader restrictions, and narrow-screen drawer/Escape handling all match the brief and hold up under inspection. Two behavioral bugs in `articles.ts` should be fixed before merge.

## Finding 1: Important: Parked saved-article state hijacks subsequent creation requests and deadlocks if that article is removed

Recommendation: fix now

In `app/src/app/articles.ts:146-149`, `create()` unconditionally short-circuits whenever `creation.get().saved` is non-null:

```ts
if (creation.get().saved) {
  await reopen();
  return;
}
```

`creation.saved` is set not only when `bible.refresh()` fails, but also on any clean departure during a held write (`articles.ts:226-234`, where `departed === true` and `problem === null`), and it is never cleared when the writer later opens or deletes that article through normal navigation or the Wiki tree.

Reproduced against `createAppServices`:
1. Start creating a `person`, navigate to another tab while the write is held (`departed = true`; write and refresh succeed, leaving `saved: actor:<id>`, `problem: null`). Then call `articles.create({ inside: "starter-places", kind: "place" })` (e.g., clicking `New article` in `Places` or `Choose article kind -> New place`). Instead of creating a place in `Places`, `create()` ignores `inside`, `kind`, and `destination`, creates zero entities, and reopens the earlier `actor:<id>` with `titleFocus` set.
2. If that parked article was later removed (moved to Trash via `removeActor`), any subsequent `articles.create({ inside: "starter-places", kind: "place" })` still creates nothing, leaves `saved` set, and surfaces `"The saved article is unavailable."` — blocking every `New article`, `Add character`, and `New <kind>` button across the app until the writer clicks `Dismiss`.

Fix: decouple retrying a failed refresh of the same creation request from starting a new article. Clear `creation.saved` when the writer opens that article normally; do not hijack `create()` when `saved` came from a clean departure (`problem === null`) or when the new creation request specifies a different intent (`inside`/`kind`/`destination`); and clear `saved` if `reopen()` sees the record is no longer active after a successful refresh.

## Finding 2: Important: Navigating away during Open saved article reports a false unavailable-article error

Recommendation: fix now

In `app/src/app/articles.ts:104-111`, `reopen()` conflates navigating away during the retry read with a missing record:

```ts
const opened = !departed && open(saved, origin.id);
creation.set({
  pending: false,
  saved: opened ? null : saved,
  problem: opened
    ? null
    : (bible.error.get() ?? "The saved article is unavailable."),
});
```

Reproduced against `createAppServices` (and present in the existing test `reopening a saved article respects navigation during its retry read` at `app/src/app/article.app.test.tsx:1982-2023`, which does not check `creation.get().problem`): when a writer clicks `Open saved article` and switches tabs while `bible.refresh()` is in flight (`departed === true`), `bible.refresh()` succeeds (`bible.error.get() === null`), `open()` is intentionally skipped, and `reopen()` sets `problem` to `"The saved article is unavailable."`. That displays a false `role="alert"` error (`Article not opened. The saved article is unavailable.`) even though the article exists and is ready to open.

Fix: when `departed` is true, set `problem: bible.error.get()` (matching `create()` at `articles.ts:232`) instead of `"The saved article is unavailable."`, and assert `creation.get().problem === null` in the departure test.

## Finding 3: Useful: Wiki toolbar creation restores focus to a previously used folder row when no tree mode is open

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 25a5157 and verified by 2-bhxm. The toolbar leaves closed menus alone and retains keyboard focus when a write fails, covered by the Wiki tree test and Chromium trials

In `app/src/app/wiki-tree.tsx:495` and `503`, `CreateButtons` calls `context.setMode(null)` unconditionally on `New article` / `Choose article kind` creation and `New folder`. When `mode` is already `null` (top Wiki toolbar), `change(null)` (`wiki-tree.tsx:152-167`) still calls `setFocus({ key: requestedFrom.current ?? "trigger", before: null })`. After an earlier folder `More` menu or page-requested folder action, clicking `New article` or `New folder` in the top toolbar jumps focus back to that unrelated folder row or `More` trigger while creation is pending (and leaves focus there if creation fails). Guarding `if (context.mode) context.setMode(null)` (or making `change(null)` a no-op when `mode === null`) avoids the stray focus move.
