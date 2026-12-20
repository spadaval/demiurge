---
schema: atelier.review
schema_version: 3
round: 1
commit: f7ec5d86be88e02b94699107ce8722eb9a017893
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Ae786383b-9096-463e-b31a-4f727318a5ac
model: null
verdict: changes
created_at: 2026-12-20T12:41:19.266Z
---

## Summary

Reviewed the full diff `master...f7ec5d86be88e02b94699107ce8722eb9a017893` across all 21 changed files (`world-home.ts`, `world-home-page.tsx`, `home-recents.ts`, `rail.tsx`, `shell.tsx`, `services.ts`, `world-chooser.tsx`, `world-file.ts`, `history-control.tsx`, `history-dialog.tsx`, `pages.tsx`, `hooks.tsx`, `styles.css`, `PRODUCT.md`, `DESIGN.md`, and tests) alongside the surrounding `manuscript.ts`, `bible.ts`, `article-drafts.ts`, `trash.ts`, `world-management.ts`, `world-registry.ts`, `app-update.ts`, `history-session.ts`, and `story/store.ts` implementations.

Verified:
- `cd app && bun run check` passed (`tsc --noEmit`, `biome check` across 362 files, and 2,439 tests across 128 files).
- `git diff --check master...f7ec5d86be88e02b94699107ce8722eb9a017893` and `atelier check` passed.
- Reproduced the pending planned-scene first-link scenario (`manuscript.startProse("planned")` with `bible.refresh()` held while `workspace.refreshDocuments()` completes) directly against `createAppServices` and `homeRecents`.

Could not verify: real browser rendering, CSS layout/wrapping geometry at narrow viewports, native keyboard/form submission, browser file downloads, or full browser-driven version checkout.

### Size

- **Complexity:** medium — introduces per-world session draft state (`world-home.ts`), recents/ownership filtering (`home-recents.ts`), and the new Home sheet (`world-home-page.tsx`), wired into reactive registry naming and departure/checkout guards across existing shell and history modules.
- **Value:** high — World home is the default landing page for every world and directly satisfies the goal of introducing the world, resuming writing, and keeping notes and links close without new storage formats.
- **Risk of merging it:** medium — touches startup/landing UI, live world renaming, departure/version guards, and recents filtering across user-facing surfaces, though storage formats stay unchanged and issues remain visible and cheap to undo.

The value outweighs the complexity and risk, and the change stays well within the item's scope. One normal-use ownership edge case needs a fix before merge.

## Finding 1: Important: Pending planned-scene first link misclassified as a loose Draft on World home

Recommendation: fix now

`HomePage` (`app/src/app/world-home-page.tsx:42-45`) computes `homeRecents(story, documents, links)` using only `bible.state`'s `story` and `articleDrafts.links`. It does not include pending first-link scene ownership from `manuscript.startProse`, even though `manuscript.ts:171-177, 257-266` deliberately records the new scene document and calls `workspace.refreshDocuments()` without waiting for `bible.refresh()`, and `rail.tsx:301-311` already checks `!view.scenes.has(document.id)` so started planned scenes never appear as loose Drafts in the sidebar.

Reproduced against `createAppServices` and `homeRecents`:
1. Add a planned scene (`id: "planned"`, `title: "The Storm"`).
2. Hold `storyRecords.list` (the `bible.refresh()` read triggered by `startSceneDocument`) and call `manuscript.startProse("planned")`, then `workspace.refreshDocuments()`.
3. While `bible.refresh()` is still in flight, `bible.error.get()` is `null` and `manuscript.state.get().view.scenes` already maps the new document to `"The Storm"`, but `homeRecents(story, documents, links).writing` returns `[{ id, title: "The Storm", kind: "Draft", ... }]` instead of `kind: "Scene"`.
4. Because `resume` looks for `recent?.writing.find((w) => w.kind === "Scene")`, World home omits `Continue The Storm` and lists the newly started planned scene under Recent writing as a loose `Draft`.

This can happen in normal use whenever a writer starts a planned scene with World home open in a second pane, or navigates back to World home before the full bible reload finishes after `workspace.refreshDocuments()`.

Pass pending planned-scene links into `homeRecents` (applying the same active-owner, Trash, and collision checks used for `articleDrafts.links`, rather than blindly mutating `story.scenes`) and add a regression covering a held `startProse` refresh.

## Finding 2: Useful: Primary Continue link inherits browser underline inside .button

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 382b7ae. The Continue link uses the button styling without an underline. Round 2 verified the change.

`app/src/app/world-home-page.tsx:64-71` changed the primary `Continue` control from a `<button>` (in the previous `pages.tsx:171`) to `<Link className="button button-primary">`, making it the only `<a>` element styled with `.button` in the app. In `app/src/app/styles.css`, the base `a` rule (`styles.css:71`) only sets `color: inherit` without `text-decoration: none`, and neither `.button` (`styles.css:1297`) nor `.home-next .button` (`styles.css:4938`) removes underlines. In a real browser, the primary `Continue` button text will render underlined. Adding `text-decoration: none` to `.button` (or `.home-next .button`) fixes it.

## Finding 3: Useful: Initial bible read failure renders the same error alert twice on World home

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 382b7ae. The initial read failure test now checks for one alert, and Chromium showed one retry action with the drawer explanations preserved.

When the initial bible load fails, `manuscript.ts:164` mirrors `bible.state`'s error into `manuscript.state` (`{ kind: "error", message }`). `app/src/app/world-home-page.tsx:127-144` renders both the `readProblem` alert (`{readProblem} Recent writing is unavailable until ownership can be read. [Try again]`) and, directly beneath it, `{state.kind === "error" && <p className="save-problem" role="alert">{state.message}</p>}`, duplicating the exact same bible error message back-to-back inside `.home` (in addition to `shell.tsx`'s `<BibleNotice />`). Gating the second alert on `state.kind === "error" && state.message !== readProblem` preserves timeline-only manuscript errors without repeating the bible error.
