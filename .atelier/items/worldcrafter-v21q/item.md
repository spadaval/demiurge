---
schema: atelier.item
schema_version: 3
id: worldcrafter-v21q
title: Build Wiki Article sheet with Plate prose, structured Infobox, and bidirectional Manuscript backlinks
status: in_review
mission: worldcrafter-ux8o
labels:
- ui
- wiki
priority: high
blocked_by:
- worldcrafter-htym
- worldcrafter-xwae
- worldcrafter-6xqh
implementers:
- thread:delegated-task:command%3Amcp%3Abf82e0b1-fa72-42a6-8833-0abcddcc28b3%3Adelegate-task%3A6b1bff0a-4604-4f9d-a8a6-95c4e9f59e1a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.406785199Z
---

## Goal

Render any World entity as a Wikipedia-style Article sheet in the current workspace shell: freeform Plate prose (its document created and linked on demand), a compact structured Infobox of its diegetic facets with direct edits through `app/src/story/commands.ts`, and clickable scene-level **"In the Manuscript"** backlinks. Wire the reverse jump from Manuscript apparatus to the article.

The World rail's folder tree and its create, rename, move and delete actions were split out to `worldcrafter-okua` by the lead on 2026-12-06. This item does not wait on it: an article opens from its existing route (`/world?at=<ref>`).

Owed to the Outcome: a writer can write an article for any World entity, see and edit what the bible holds about it, and jump both ways between the article and the scenes that touch it.

## Done when

- [x] Opening an actor, object or entity shows the Article sheet in place of the plain record sheet: its name as the title, its prose, its Infobox and its backlinks. The title field renames the record through its command, using the per-document rename state from `worldcrafter-6xqh`.
- [x] The article's prose is an editable Plate document. When the record has no `documentId`, the document is created and linked the first time the writer writes, in one storage batch with `setArticleDocument` (as `addSceneWithDocument` does for a scene), and a failed write leaves neither. Viewing an article creates nothing. The prose survives a reload, and the same article open in two panes follows the split shell's one-editor rule.
- [x] A compact Infobox shows the record's structured facets where its kind has them (`Drives`, `Memberships`, `Knowledge`, atomic `Fact`s, `Events`, `Counts`), with direct edits through `app/src/story/commands.ts`, reusing the inspector's existing edit controls.
- [x] **In the Manuscript** lists the scenes `entityBacklinks(story, ref)` returns, in telling order with their link kinds, and each opens its scene. The facts, events, drives and open questions it returns link to their records.
- [x] A reference to an entity or an atomic `Fact` in Manuscript apparatus (a gloss note, a margin reference) opens its Article sheet or record.
- [x] A World link resolves its ref through `resolveRef` before opening, so a link to a folded record opens the surviving article.
- [x] `RecordActions` in `app/src/app/inspector.tsx` no longer finds an actor's article by matching a legacy entry's title; it uses the record's `documentId`.
- [x] App tests cover a fresh non-demo world: open a place, write prose, reload, edit a fact in the Infobox, and follow a backlink to its scene and a reference back. `cd app && bun run check` passes.

## Lead notes

- An article's name is its entity's `name`, stored once: follow `.atelier/missions/worldcrafter-ux8o/architecture.md` §5. Do not store a second copy in the document's title and sync the two.
- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- The folded-record link is `worldcrafter-htym` review finding `3-wpul.4`: today `ScopeLine` in `app/src/app/topics.tsx` links the original ref, and `RecordSheet` shows "Removed record".
- Reuse the per-document rename state from `worldcrafter-6xqh` for an article's title field; do not keep a draft or a rename's outcome in the field component.

## Scope

In: the Article sheet (`app/src/app/inspector.tsx` or a component beside it), the Infobox, on-demand article documents, backlink navigation, and tests. Out: the World rail's folder tree (`worldcrafter-okua`), the IDE split-pane shell and stacked sidebar (`worldcrafter-ejbb`), paragraph-level prose mention scanning (`worldcrafter-eh1z`).

## Report

Opening an actor, object or entity (`/world?at=<ref>`) now shows an Article sheet: the record's name as an editable title, its prose as a Plate editor, an Infobox beside it in the gloss column, and **In the Manuscript** under it. Other records keep the plain record sheet.

What was built, by Done-when line:

- **Article sheet and title.** `ArticleSheet` in `app/src/app/inspector.tsx`; the title field and prose live in the new `app/src/app/article.tsx`. The title renames with `updateActor`, `updateObject` or `updateEntity` through the story queue (`renameArticle`, modelled on `Manuscript.rename`). Its draft, pending rename and refusal sit in `titleDrafts`, keyed by the record (`article:<ref>`), not the document, because an article may have no document yet. The name is stored once, on the record (architecture §5).
- **Prose on demand.** `addArticleDocument` in `app/src/story/store.ts` stores the document and applies `setArticleDocument` in one batch, and refuses an article that already links a document. A failed batch leaves neither (store test). Until the first write, the article is edited in a draft editor held by a new `articleDrafts` service. Holding it in a service rather than the component means a draft survives moving between panes, and the app test can type into it. The first non-empty change triggers the write. After that, the sheet edits the document through `Workspace.hold`, a new lease on a session without a tab; releasing it saves first. Text typed while the write was in flight is carried over to the session's editor. Just viewing an article creates nothing (app test).
- **One-editor rule.** The shell's liveness is now keyed by what a tab edits (`editorKeyOf`): a document tab's document, or an article's document, or the article itself before it has one. One editor is shared across a document tab and a World tab on the same prose. Non-live panes show a mirror, or "No article written yet".
- **Infobox.** Shows kind, notes, drives, Belongs to and Members, Knowledge (what an actor knows), Known to, Facts, Events (participation with role) and Counts. The bible has no direct link from a count to an article, so a count is listed when a fact names it together with the article. Facts can be rewritten (`updateFact`) and added (`addFact`, with `about` set to the article) using the inspector's `ReasonForm`, which gained an `initial` value. Counts use the existing `CountValueForm`, and gaps use `GapControls`.
- **In the Manuscript.** Lists the scenes from `entityBacklinks` in telling order, with their link kinds; each scene opens its prose tab through `RecordRef`. The facts, events, drives and open questions it returns link to their records.
- **Apparatus back-links.** Bible gloss runs that name a record now carry the record's ref (`NoteRun.ref`, built by `named()` in `app/src/layers/bible.ts`), and the gloss shows them as links to the record's sheet. This covers the Planted, Pays off, Irony/Viewpoint, Withheld and event notes. I found no separate "margin reference" in the apparatus: the margin carries only speaker cues. The record-mark hairlines in the prose are not clickable.
- **Folded records.** `WorldPage`, `worldTabTitle` and `RecordRef` resolve refs through `resolveRef`, and `ScopeLine` in `topics.tsx` links `currentRef(story, scope.ref)`. A link to a folded record opens the surviving article (app test).
- **RecordActions.** Now uses the record's `documentId` ("Open the article in its own tab"); the legacy entry title match and `worldIndex` are gone from it.
- **Tests.** The new `app/src/app/article.app.test.tsx` covers a fresh world end to end: open a place, see that viewing creates nothing, write the first prose, keep writing, rename, reload, rewrite a fact in the Infobox, follow the backlink to the scene, and follow its gloss reference back. It also covers the article in two panes and a folded-record link. Also new: tests for `addArticleDocument` (store) and `Workspace.hold`. Inspector and topic tests that read an actor's sheet were updated for the Article sheet. `cd app && bun run check` passes: 1912 pass, 0 fail.

Things to weigh in review:

- An actor's sheet no longer shows the **Touches / Touched by** aside. The Infobox and backlinks replace it; most of what it listed is still there.
- (Round 2) An article's document opened in its own tab now shows and renames its record, through `linkedName` in `app/src/app/names.ts` and `Manuscript.rename`. Its title field shares the Article sheet's draft (`useTitleKey`). The agent's prose listing (`stored-prose.ts`) still lists only scenes' prose, as before.
- I didn't check the layout in a browser: the repo forbids a dev server here. The CSS follows the existing record-sheet grid (prose column, gloss column), and narrow panes fall back to one column.
- In some full runs, `generate.app.test.tsx` "the inline actions show once the caret rests…" timed out. It passes alone, alongside the article tests, and in three later full `src/app` runs; master's `src/app` passed twice. It looks timing-sensitive under load. I didn't change that code.

### Round 2

- **First write (1-u8qi.1).** The first write now belongs to `createArticleDrafts` in the new `app/src/app/article-drafts.ts`, not to the mounted sheet. Once the batch lands, the service holds the document's session, copies in what was typed during the write, saves it and releases it, whether or not a sheet is open. From the moment of that copy, the draft takes no more typing. A new `Workspace.track` counts the draft and the write in flight in `hasUnsavedChanges`, and `flushAll` waits for them and retries a failed write. Regression test: hold the batch, type more, leave, land it, flush, reload. Every word is kept.
- **Document tab name (1-u8qi.2).** See the bullet above: the tab label, title field and rename all resolve to the record, and the document's stored title is never written. Regression test: the document tab shows the record's renamed name, renaming there renames the entity, and the document's stored title stays as it was.
- **Gloss actors (1-u8qi.3).** Irony and viewpoint notes now link the viewpoint actor, the records in what it believes, and the knowledge turns' records and events. Version notes link their tellers and event. The sentences read as before. A linked run outside full ink keeps the note's ink. Tests: refs on the Irony and Version runs (`bible.test.ts`), and an app test that follows a teller's name from the gloss to that actor's article.

`bun run check` passes: 1915 pass, 0 fail.

### Round 3

- **Failed hand-off (2-t4t4.1).** A draft whose first write is stored keeps its document ID and stays pending until a writable session takes it. If the session fails to load or opens read-only (`no_snapshot`), the draft keeps its writing, counts as unsaved in `Workspace.track`, and shows why under the article (`DraftProblem`). `flushAll` hands it to that same document again and doesn't call `addArticleDocument` twice. Whoever loads the document's session first (the service, the Article sheet or a document tab), the draft goes in as the session loads, before anyone can type there, through a subscription to `workspace.loaded`. New regressions in `article.app.test.tsx` cover a failed document load and a failed snapshot listing: hold the first batch, type more, leave, land it with storage failing, check the work is still unsaved and its problem shown, recover, flush with no sheet open, reload, and every word is kept. `bun run check` passes: 1917 pass, 0 fail.

### Responses

- 1-u8qi.1: fixed in e5ab07e372bb0e6ffac2494a267931ca1a9fc71f
- 1-u8qi.2: fixed in e5ab07e372bb0e6ffac2494a267931ca1a9fc71f
- 1-u8qi.3: fixed in e5ab07e372bb0e6ffac2494a267931ca1a9fc71f
- 2-t4t4.1: fixed in 11e7c8a532e4799aea8a199e12e86afcd4fdd378
