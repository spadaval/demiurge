---
schema: atelier.review
schema_version: 3
round: 3
commit: 8fa90b81ae9d617515f0a92998ff792de8aa11e4
reviewers:
- thread:delegated-task:command%3Amcp%3A73632dff-ca4f-4bff-af72-4c9328165b84%3Adelegate-task%3Aa7ebf5c0-0866-44d7-ae15-4483df40e072
model: null
verdict: approve
created_at: 2026-12-21T23:48:51.010Z
---

## Summary

Reviewed the round-3 change (`09882107..8fa90b81ae9d`, implementation commit `0ecf6229`) and verified its interactions across the full `master...8fa90b81ae9d` diff against the item Goal, Scope, Done when criteria, `docs/rebuild/find.md`, and `.atelier/missions/worldcrafter-ey1n/decisions.md`.

Checked:
- Audited all round-3 code, test, and doc changes in `app/src/app/trash.ts`, `app/src/app/services.ts`, `app/src/app/trash.app.test.tsx`, `app/src/app/article.tsx`, `app/src/app/shell.tsx`, `app/src/app/article.app.test.tsx`, `app/src/workspace/find.ts`, `app/src/workspace/find.test.ts`, and `docs/rebuild/find.md`, along with `app/src/find/text.ts` and `app/src/app/draft-key.ts`.
- Audited every reference to `DraftKey`, `documentDraftKey`, `articleDraftKey`, `trash.suspended`, `editorKeyOf`, `tabEditorKey`, `livePane`, and `SCRATCHPAD_TAB` across `app/src/` to confirm no unencoded string comparisons remain and `SCRATCHPAD_TAB` (`"sheet:scratchpad"`) cannot collide with JSON-tuple `DraftKey` values.
- Verified with `bun -e` across all 1,112,064 Unicode scalar values (`U+0000..U+10FFFF`, excluding surrogates) that no non-whitespace character folds to an empty string under `fold()`, confirming that `field.text.folded.includes(normalized)` and `field.text.first(normalized)` agree on match presence and ranking while deferring offset mapping to the paginated slice.
- Ran `atelier check`, `git diff --check master...8fa90b81ae9d617515f0a92998ff792de8aa11e4`, `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit`, and `bun run lint` (`biome check`, 462 files): all passed cleanly.
- Ran targeted test suites: `bun test src/find/text.test.ts src/workspace/find.test.ts src/workspace/writing.test.ts src/app/title-drafts.test.ts src/app/article.app.test.tsx src/app/trash.app.test.tsx src/app/manuscript-titles.app.test.tsx src/app/app-update.test.tsx src/app/bookkeeping.test.tsx src/app/writing-work.test.tsx src/app/scratchpad.app.test.tsx src/manuscript/` (726 pass, 0 fail, 21,047 assertions across 15 files) and `bun test src/app/panes.app.test.tsx` (17 pass, 0 fail, 79 assertions).
- Did not run the full 167-file test suite or live Chromium/device probes (browser integration belongs to the mission lead, and the Find dialog belongs to `worldcrafter-b8lv`).

Finding `2-wia3.2` is fixed, the previously deferred split-pane `editorKeyOf`/`tabEditorKey` key-encoding issue (`2-wia3.3`) is also cleanly resolved without breaking shared-editor mirrors or Scratchpad, and deferring Unicode offset mapping until after pagination preserves ranking, excerpts, and capability-failure handling while avoiding unnecessary segmentation on off-page matches. No new findings remain.

## Finding 1: Important: documentWork.setBlocked checks raw document IDs against DraftKey-encoded trash.suspended
Recommendation: fix now
Was: 2-wia3.2
Response: fixed in 0ecf622969b4d504efd4154898162046187c0945
Now: fixed

Verified in `app/src/app/trash.ts:652` and `app/src/app/services.ts:190-192`: `trash.suspended` is now typed as `Store<ReadonlySet<DraftKey>>` and `documentWork.setBlocked` checks `trash.suspended.get().has(documentDraftKey(id))`. The regression test in `app/src/app/trash.app.test.tsx:1522-1559` confirms that a Trash hold blocks document tools on `"doc-mara"` until rollback while leaving unrelated loose documents with IDs equal to `articleDraftKey(MARA)` and `documentDraftKey("doc-mara")` unblocked.
