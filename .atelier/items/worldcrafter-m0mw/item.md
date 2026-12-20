---
schema: atelier.item
schema_version: 3
id: worldcrafter-m0mw
title: Keep prose typed after reopening an article before its first link refreshes
status: in_review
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

- [x] A regression holds the first bible refresh while the first document session opens, leaves and reopens the article, types more, then releases the refresh and flushes. Every word reaches the article's one document, in order. Use deterministic storage barriers. Verify an earlier read completes before the write on the shared queue. Exercise a failed post-write refresh as well as a held one.
- [x] While the link refresh is held, show the article in two panes, then as a sheet alongside its document. Use one live editor for that identity and mirror the writing in the other pane. Switch focus in both directions without dropped keys or a false empty state. Check before and after the refresh.
- [x] The pending writing counts as unsaved until stored, the final flush clears it, and reloading keeps the complete writing without a duplicate document or an "already links document" error.
- [x] The article's first-save tests and `cd app && bun run check` pass.

## Scope

`app/src/app/article-drafts.ts`, `app/src/app/article.tsx`, pane ownership in `app/src/app/shell.tsx`, their tests, and workspace session ownership only if needed. Preserve the uninterrupted editor handoff fixed by `worldcrafter-tgoi`, the read-only failure guarantees and the guard against replacing an existing article document.

## Report

The original held-refresh reopen path already worked at the base. The split-pane hazard from mission plan finding `1-u7n1.5` remained: the first-link ownership gap let an Article sheet show an empty mirror or mount a live editor alongside its document tab. The temporary link is now a reactive store of document IDs and article owners. Pane identity and Article mirrors use it until the next successful bible read; a failed refresh retains it. The first-write editor handoff, snapshots, read-only refusals and existing-link storage guard remain in place.

The lead also reproduced two paths through the same gap and requested their minimal fixes: the rail exposed the newly owned document under loose Drafts, and editing its document-tab title renamed only the document rather than its article owner. Drafts now filters the same temporary ownership store. The document title field shares the Article sheet's title draft and article rename command during the first-link window. PRODUCT.md and DESIGN.md describe the resulting interaction. No storage format, queue or session ownership rewrite was needed.

Evidence:

- Before implementation, all 14 existing article tests passed, including the held-refresh reopen sequence. The new regressions reproduced empty split mirrors and an unshared document title draft.
- Explicit storage arrival/release barriers hold the real first post-write `storyRecords.list`, or fail it across reconnects. A separate queued-read regression proves the earlier bible read completes before the first document write, without publishing an artificial out-of-order snapshot.
- Held and failed refresh tests leave and reopen the article, append prose, flush and reload. They verify complete ordered text, exactly one stored document, the original article link, no draft problem and no remaining unsaved changes. The failure test waits for the bible error before reopening.
- Splits made before and after the first write exercise two Article sheets, then an Article sheet beside its document tab. Each focus transfer types at the caret, verifies the mounted focused element and the one session editor, checks one writable prose surface and a current mirror, and repeats after the bible refresh. Final flush and reload retain every word in one document.
- A separate regression checks that the stored first document is absent from Drafts before and after the refresh. The title regression types in the document title while refresh is held, verifies the Article title immediately shares it, commits on Enter, and checks the article owner and both routes after reload.
- Validation: `cd app && bun run check` passed: TypeScript, Biome (357 files), and 2,416 tests across 126 files, including all 20 article app tests. `git diff --check` and `atelier check` passed. The staged diff contains only this item, the seven app files and PRODUCT.md/DESIGN.md; `git diff --cached --check` and `atelier check --staged` passed.

Limitations: app regressions use happy-dom, memory storage and editor transforms at the caret. They establish storage ordering, focus ownership and rendered editor/mirror state; they do not establish native browser key dispatch, physical phone behavior, IndexedDB scheduling, live sync or deployed service-worker behavior. No dev server, watch command, build, live operation, merge or push was run. Independent review remains required before landing.
