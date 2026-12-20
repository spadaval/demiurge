---
schema: atelier.item
schema_version: 3
id: worldcrafter-m0mw
title: Keep prose typed after reopening an article before its first link refreshes
status: open
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T21:50:12.087600384Z
---

## Goal

Keep writing made after a writer reopens a new article while its first document exists in storage but the bible has not read its link yet. The first document session can take the draft and remove it from `articleDrafts` before that refresh finishes. Reopening the sheet then makes a new empty draft. Once the bible catches up, the sheet shows the original document, and the newly typed words stay stranded in the second draft: `addArticleDocument` refuses because the article already links a document. `flushAll` cannot save those words.

Review of `worldcrafter-tgoi` reproduced this both with its change and with `article.tsx` and `article-drafts.ts` from `6c0f69e`. Hold `storyRecords.list` after the first batch containing `saveDocument`, while allowing document loads and snapshots to finish. Type "Original.", wait for the first session to open, leave the article and reopen it, type "Stranded.", then release the bible read and flush. One document still holds "Original.", the sheet shows that text, `hasUnsavedChanges()` stays true, and the draft problem says "already links document". No second document is stored, contrary to the initial description in `worldcrafter-tgoi`'s Report: the guard in `addArticleDocument` prevents it.

## Done when

- [ ] A regression holds the first bible refresh while the first document session opens, leaves and reopens the article, types more, then releases the refresh and flushes. Every word reaches the article's one document, in order; the current code fails this regression.
- [ ] The pending writing counts as unsaved until stored, the final flush clears it, and reloading keeps the complete writing without a duplicate document or an "already links document" error.
- [ ] The article's first-save tests and `cd app && bun run check` pass.

## Scope

`app/src/app/article-drafts.ts`, `app/src/app/article.tsx`, their tests, and workspace session ownership only if needed. Preserve the uninterrupted editor handoff fixed by `worldcrafter-tgoi`, the read-only failure guarantees and the guard against replacing an existing article document.
