---
schema: atelier.review
schema_version: 3
round: 2
commit: 0988210747df762a95a67090a8ae4fb7b9065596
reviewers:
- thread:delegated-task:command%3Amcp%3A73632dff-ca4f-4bff-af72-4c9328165b84%3Adelegate-task%3A205aafdd-8c3f-40f1-9de4-d20de5c24d1c
model: null
verdict: changes
created_at: 2026-12-21T23:39:22.818Z
---

## Summary

Reviewed the round-2 change (`a421666e..0988210747df`, implementation commit `6bffc5d6`) and full diff (`master...0988210747df`) against the item Goal, Scope, Done when criteria, `docs/rebuild/find.md`, and `.atelier/missions/worldcrafter-ey1n/decisions.md`.

Checked:
- Audited `app/src/find/text.ts`, `app/src/workspace/find.ts`, `app/src/workspace/writing.ts`, `app/src/workspace/writing-metadata.ts`, `app/src/app/draft-key.ts`, `app/src/app/title-drafts.ts`, `app/src/app/article-drafts.ts`, `app/src/app/writing-metadata.ts`, `app/src/app/trash.ts`, `app/src/app/trash-page.tsx`, `app/src/app/services.ts`, `app/src/app/pages.tsx`, `app/src/app/article.tsx`, `app/src/app/document-work.ts`, `app/src/app/shell.tsx`, and the metadata draft stores (`articles.ts`, `folders.ts`, `manuscript-pages.ts`, `manuscript-plan-drafts.ts`), plus the new and updated tests and contract docs.
- Ran `atelier check`, `git diff --check master...0988210747df`, `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit`, and `bun run lint` (`biome check`, 462 files): all passed cleanly.
- Ran targeted tests: `bun test src/find/text.test.ts src/workspace/find.test.ts src/workspace/writing.test.ts src/app/title-drafts.test.ts src/app/article.app.test.tsx src/app/trash.app.test.tsx src/app/manuscript-titles.app.test.tsx src/app/app-update.test.tsx src/manuscript/` (471 pass, 0 fail, 18,779 assertions) and `bun test src/app/bookkeeping.test.tsx src/app/writing-work.test.tsx` (227 pass, 0 fail, 1,963 assertions).
- Ran exhaustive `bun -e` Unicode scans over `U+0000..U+10FFFF` confirming `U+0130` (`İ`) is the only NFC code point whose `.toLowerCase()` changes UTF-16 length and that no other NFC code point expands under `.toLowerCase().normalize("NFC")`.
- Audited every consumer of `DraftKey` / `trash.suspended` and directly reproduced a regression in `documentWork.setBlocked` (`app/src/app/services.ts:190`) using `bun -e` against `createAppServices`.
- Did not run the full 167-file test suite or browser/Chromium integration probes (owned by the mission lead).

The round-1 `FindText` finding, the deferred long-preceding-grapheme case, segmentation-failure handling, and frozen/privately-pinned activation targets all hold. One new `fix now` regression introduced by the round-2 `DraftKey` migration in `trash.ts` / `services.ts` blocks merge.

## Finding 1: Important: FindText's direct fast path splits multi-unit graphemes and shifts offsets when İ cancels a lowercase NFC contraction
Recommendation: fix now
Was: 1-lz4q.1
Response: fixed in 6bffc5d676de8fda3c9aeb983260f21c3be06c57
Now: fixed

Verified in `app/src/find/text.ts`: `this.direct` now excludes `"İ"` and snaps both endpoints to complete grapheme boundaries via `segments.containing()`. Exhaustive Unicode scans confirm `U+0130` is the sole NFC expansion under `fold()`, and all 36 Unicode regressions in `app/src/find/text.test.ts` (including the deferred long-preceding-grapheme extract case from `1-lz4q.2`) pass.

## Finding 2: Important: documentWork.setBlocked checks raw document IDs against DraftKey-encoded trash.suspended
Recommendation: fix now

In round 2 (`6bffc5d6`), `app/src/app/trash.ts` changed `trash.suspended` to store `DraftKey`-encoded values (`documentDraftKey(id)` = `JSON.stringify(["document", id])` and `articleDraftKey(article)`), but line 652 kept a widening type assertion:

```ts
suspended: suspended as Store<ReadonlySet<string>>,
```

Because that cast erased the `DraftKey` brand, TypeScript did not catch `app/src/app/services.ts:190`:

```ts
documentWork.setBlocked((id) => trash.suspended.get().has(id));
```

`DocumentWorkSlot.operate()` (`app/src/app/document-work.ts:105`) passes the raw `documentId` into `blocked(documentId)`. This breaks the Trash suspension guard for `documentWork` in normal use and aliases encoded-looking imported IDs (against the round-2 Done when line to preserve Trash blockers/held editors and keep arbitrary imported IDs distinct):

1. **Suspended documents are no longer blocked during Trash removal:** While a document `"doc-mara"` is held in `trash.suspended` (as `'["document","doc-mara"]'`), `trash.suspended.get().has("doc-mara")` returns `false`, so `documentWork.slot("doc-mara", ...).operate(...)` runs against a document being moved to Trash instead of returning `undefined`.
2. **Unrelated documents with encoded-looking IDs are spuriously blocked:** If an imported loose document has ID `documentDraftKey("doc-mara")` (`'["document","doc-mara"]'`), removing Mara blocks `documentWork` operations on that unrelated loose document.

Directly reproduced with `bun -e` against `createAppServices` while holding the Trash marker commit for `MARA` (`"doc-mara"`):
- `trash.suspended` contained `["[\"document\",\"doc-mara\"]", "[\"article\",\"actor\",\"mara\"]"]`
- `services.documentWork.slot("doc-mara", ...).operate(...)` executed and returned `"RAN_ON_SUSPENDED_DOC"` (should be `undefined`)
- `services.documentWork.slot(documentDraftKey("doc-mara"), ...).operate(...)` returned `undefined` (should have executed)

Fix:
- Expose `trash.suspended` as `Store<ReadonlySet<DraftKey>>` (remove the `as Store<ReadonlySet<string>>` cast at `app/src/app/trash.ts:652`).
- Update `app/src/app/services.ts:190` to `documentWork.setBlocked((id) => trash.suspended.get().has(documentDraftKey(id)));`.
- Add a regression test in `app/src/app/trash.app.test.tsx` (or `writing-work.test.tsx`) confirming that during a Trash hold, `documentWork.slot(removedDocId, ...).operate(...)` is blocked while an unrelated document whose ID equals `documentDraftKey(removedDocId)` (or `articleDraftKey(...)`) is not blocked.

## Finding 3: Useful: editorKeyOf and tabEditorKey still compare raw document IDs against encoded articleDraftKey
Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 0ecf6229 and verified in review 3-qokg. In a 1,400-pixel Chromium split, both editors remained writable across focus changes, first article save and reload with a loose document ID equal to the article key.

In `app/src/app/article.tsx:54-69` (`editorKeyOf`) and `app/src/app/shell.tsx:530-543` (`tabEditorKey`), a document tab produces its raw `documentId` while an unlinked article tab produces `articleDraftKey(tab.record)`. If an imported loose document has an ID equal to `articleDraftKey(subject)` (one of the ID shapes tested in `article.app.test.tsx:2261`) and is open in a split pane alongside that unlinked article, `livePane` (`app/src/app/shell.tsx:549-559`) treats both panes as sharing one prose editor and renders the unfocused pane as a mirror instead of editable prose. This was pre-existing (previously colliding on `"article:kind:id"`, now shifted to `'["article","kind","id"]'`), so the change did not worsen it; encoding document IDs in `editorKeyOf`/`tabEditorKey` with `documentDraftKey` can close this cleanly as follow-up work.
