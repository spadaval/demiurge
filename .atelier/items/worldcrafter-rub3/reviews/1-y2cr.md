---
schema: atelier.review
schema_version: 3
round: 1
commit: 1ce1d50850bd4b0fa3a9842060e834ac05e9e631
reviewers:
- thread:delegated-task:command%3Amcp%3Aa931aa2b-644c-4b5a-93ef-5b2525ac36c9%3Adelegate-task%3A6645c9b5-8794-4391-803b-a42ffb3cc83a
model: null
verdict: changes
created_at: 2026-12-21T20:02:22.368Z
---

## Summary

Checked the full `master...1ce1d50850bd4b0fa3a9842060e834ac05e9e631` diff across `app/src/workspace/writing.ts`, `app/src/app/world-home-page.tsx`, `app/src/app/article-drafts.ts`, `app/src/app/bible.ts`, `app/src/app/hooks.tsx`, `app/src/app/services.ts`, `app/src/app/styles.css`, `docs/rebuild/workspace-writing.md`, `PRODUCT.md`, `DESIGN.md`, and both test suites, alongside the enabler contracts (`saved-view.ts`, `projection.ts`) and workspace/session/manuscript callers.

Verified locally:
- `NODE_OPTIONS=--max-old-space-size=4096 ./node_modules/.bin/tsc --noEmit` and `./node_modules/.bin/biome check` pass cleanly (default Node heap without 4 GiB OOMs during `tsc --noEmit`, matching the report's note).
- `bun test src/workspace/writing.test.ts src/app/world-home.app.test.tsx src/app/work-guards.app.test.tsx src/app/article.app.test.tsx`: 200/200 tests pass (2,134 assertions), including the 1,000-scene / 1,001,000-word scale test (~218 ms initial, ~15.5 ms for 20 edits, 0 reads while typing).
- `atelier check` passes.
- Ran targeted `bun -e` reproductions against `createWriting` for `no_snapshot` article adoption failure and `manuscript.startProse` with a held bible refresh.
- Did not run the entire 160-file test suite or a real Chromium visual check (the report also leaves Chromium checks to the mission lead).

- **Complexity:** medium — adds one 279-line ephemeral workspace service (`createWriting`) with epoch-guarded refresh, recovery barrier, and WeakMap projection caching, wired into startup, bible commits, article drafts, and World home, with a shared contract for later Find and download.
- **Value:** high — directly delivers World home's live/saved manuscript total and the shared workspace service uniting `readSavedWriting` and `projectManuscript` for the mission outcome.
- **Risk of merging it:** medium — runs on World home and startup for every world, where live-overlay bugs can hide unsaved edits or misreport save status, though it writes no durable state and is cheap to fix.

The value justifies the complexity and risk; no scope reduction is needed, but two `fix now` findings should be resolved before merge.

## Finding 1: Important: Unadopted article first prose is dropped and marked saved when a read-only session is open

Recommendation: fix now

In `app/src/workspace/writing.ts` (lines 94–106 and 132–140), `publish()` resolves both `session = workspace.session(body.documentId)` and `draft = drafts.find(...)`, then prefers `session` over `draft` (`session?.editor ?? draft?.editor` and `session ? statusOf(session) : draft ? ...`).

In a writer tab, when an article's first prose stores its document (`addArticleDocument`) and `handOff` or another open hits a `no_snapshot` failure (e.g., disk full when taking the open snapshot), `openDocumentSession` opens a read-only session that does not adopt `draft.editor`. `articleDrafts.adopt` (`app/src/app/article-drafts.ts:169-179`) records `draft.problem` and keeps the draft unhanded in `waiting` with `workspace.hasUnsavedChanges() === true`. Because `session` is loaded and read-only (`statusOf(session) === "saved"`), `writing.ts` projects the stale `session.editor` instead of `draft.editor`—dropping what the writer typed while the first write ran—and reports `status: "saved"` instead of `"failed"`, hiding the failure and `Retry saves` on World home.

Reproduced directly against `createWriting` + `createArticleDrafts` with `snapshots.save` returning a storage failure: after typing `"First prose"` and `" extra unsaved words"` while `workspace.hold(docId)` holds the `no_snapshot` session, `articleDrafts.hasUnsavedChanges()` is `true` and `articleDrafts.problem` is set, yet `writing.state.get()` reports `status: "saved"` and `page.projection.plain.text === "First prose"`.

Because `articleDrafts.writing()` already filters to `!draft.handed`, any matching `draft` is by definition unadopted and owns the live prose/problem. Prefer `draft` before `session` when picking the editor and computing `status`, and add a regression test for `no_snapshot` adoption failure and recovery.

## Finding 2: Important: Pending first scene link is claimed in Done when and the Report but untested

Recommendation: fix now

Done when item 3 requires checking one contribution per visible scene during "creation with a pending link", and the Report explicitly states that the suite covers "pending first scene links". Neither `app/src/workspace/writing.test.ts` nor the new tests in `app/src/app/world-home.app.test.tsx` exercise scene creation or `startProse` while the bible link refresh is held or failed: `writing.test.ts` never calls `startProse`, `createScene`, `startSceneDocument`, or `addSceneWithDocument`; the new World home tests call `createScene()` only in the settled path; and the pre-existing `checkFirstLink` test (`world-home.app.test.tsx:224-337`) never inspects `writing` or `[aria-label="Current manuscript"]`.

A `bun -e` reproduction confirmed `manuscript.startProse` with held `storyRecords.list` currently works (`words: 4`, `status: "unsaved"`, `drafts: 0`, `scenes: 1` while `bible.state` still has `documentId: undefined`), so the implementation holds, but the proof does not yet demonstrate the claim. Add a permanent test covering `startProse` / scene creation with a held or failed bible refresh and live typing, verifying one scene contribution and no loose-draft duplication.

## Finding 3: Useful: Failed repair save on an `invalid_content` page reports status `saved`

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in e67b400f and verified in 2-vw03. A failed repair now offers Retry saves while withholding the malformed body.

In `app/src/workspace/writing.ts` (lines 90–92), any `body.kind === "problem"` returns early with `status: "saved"`. If a page's stored document has `reason: "invalid_content"` and the writer opens it to repair it in memory, a failed save on that open session will not surface `status: "failed"` or `Retry saves` on World home (though the page remains `incomplete: true` with `projection: null`, and the document tab itself still reports the save error). Checking `workspace.session(body.problem.documentId)` status for `invalid_content` while keeping `projection: null` and `incomplete: true` would keep World home's retry surface consistent.

## Finding 4: Useful: `Retry saves` and `Refresh` buttons have no spacing between them

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in e67b400f and verified in 2-vw03. Chromium measured a seven-pixel gap and both controls at least 44 pixels high at all three widths.

In `app/src/app/world-home-page.tsx` (lines 513–535) and `app/src/app/styles.css` (lines 6127–6144), `Retry saves` and `Refresh` render as sibling `inline-flex` `.button` elements inside `.home-manuscript` with no wrapper flex gap or margin, so their borders sit flush against each other horizontally and when wrapped on narrow viewports. Grouping the action buttons in a wrapping flex container with a small gap would keep both 44px targets visually distinct.
