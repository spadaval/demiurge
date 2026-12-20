---
schema: atelier.item
schema_version: 3
id: worldcrafter-m0mw
title: Keep prose typed after reopening an article before its first link refreshes
status: building
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Adf48cd37-388c-4492-9bc9-308b0a6ee4e9
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T21:50:12.087600384Z
---

## Goal

Keep writing made after a writer reopens a new article while its first document exists in storage but the bible has not read its link yet. In the original failure, the first document session could take the draft and remove it from `articleDrafts` before that refresh finishes. Reopening the sheet then made a new empty draft. Once the bible caught up, the sheet showed the original document. The new words stayed in a second draft that could never save.

Review of `worldcrafter-tgoi` reproduced this both with its change and with `article.tsx` and `article-drafts.ts` from `6c0f69e`. Hold `storyRecords.list` after the first batch containing `saveDocument`, while allowing document loads and snapshots to finish. Type "Original.", wait for the first session to open, leave the article and reopen it, type "Stranded.", then release the bible read and flush. One document still holds "Original.", the sheet shows that text, `hasUnsavedChanges()` stays true, and the draft problem says "already links document". No second document is stored, contrary to the initial description in `worldcrafter-tgoi`'s Report: the guard in `addArticleDocument` prevents it.

At 2a7e79a the original sequence passes. b09a829 added a temporary link in ArticleDrafts and a held-read test in article.app.test.tsx. A controlled trial showed that loadStory and addArticleDocument share a queue on the same adapter. A pre-link read blocks the save until it finishes. A post-write refresh can still stall or fail.

## Done when

- [ ] A regression holds the first bible refresh while the first document session opens, leaves and reopens the article, types more, then releases the refresh and flushes. Every word reaches the article's one document, in order. Use deterministic storage barriers. Verify an earlier read completes before the write on the shared queue. Exercise a failed post-write refresh as well as a held one.
- [ ] While the link refresh is held, show the article in two panes, then as a sheet alongside its document. Use one live editor for that identity and mirror the writing in the other pane. Switch focus in both directions without dropped keys or a false empty state. Check before and after the refresh.
- [ ] The pending writing counts as unsaved until stored, the final flush clears it, and reloading keeps the complete writing without a duplicate document or an "already links document" error.
- [ ] The article's first-save tests and `cd app && bun run check` pass.

## Scope

`app/src/app/article-drafts.ts`, `app/src/app/article.tsx`, pane ownership in `app/src/app/shell.tsx`, their tests, and workspace session ownership only if needed. Preserve the uninterrupted editor handoff fixed by `worldcrafter-tgoi`, the read-only failure guarantees and the guard against replacing an existing article document.
