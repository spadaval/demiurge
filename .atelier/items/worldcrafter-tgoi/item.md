---
schema: atelier.item
schema_version: 3
id: worldcrafter-tgoi
title: Keep every keystroke when a new article's first prose becomes a document
status: in_review
mission: worldcrafter-ejbb
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A600fe9a5-0ea8-4005-b3e6-844c40d73bb7%3Adelegate-task%3A5ced3e69-e3d1-41b8-a645-0c016fbda802
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T21:25:23.293350174Z
---

## Goal

A writer who makes a Wiki article and starts typing its prose loses part of the first paragraph. The mission's close verification reproduced it twice on the built app in a fresh real world, typing one continuous string into a new article's empty prose:

- At 1280px, 128 characters typed, 70 kept: the text stops at "from the wat" and nothing typed after that arrives.
- At 1440px, 199 typed, 135 kept: 64 characters are missing from the middle.

The exported JSON holds the shortened text too, so the words are gone, not hidden. A new scene does not have this problem, because its document exists before the writer can type.

An article has no document until its first writing. `app/src/app/article-drafts.ts` keeps that writing in a draft editor, stores a document on the first change, and copies the draft into the document's session. The copy itself is careful. What drops keys is the sheet: `ArticleProse` in `app/src/app/article.tsx` stops rendering the draft's editor as soon as the bible shows a `documentId`, `HeldProse` renders nothing while the session loads, and focus comes back in an effect after that. Between those moments no editor has the caret, and what the writer types goes nowhere. In the first reproduction the caret did not come back at all.

## Done when

- [x] A script in `app/scripts/`, run by a `package.json` command named in the Report, drives headless Chrome against the built app in a fresh non-demo world: it makes an article, types at least 200 characters and one paragraph break into the empty prose in a single continuous action, and finds every character in the editor and in the stored document. It serves `app/dist/` itself and exits when done. It fails on `master` at `6c0f69e` and passes with the fix; the Report quotes both runs.
- [x] From the first keystroke until the document is saved, the article's prose always has one focused, writable editor. A test with storage that answers slowly types at every step of the first save (before the write, during it, after the bible shows the document, while the session loads) and finds all of it saved, in order, with the caret where the writer left it.
- [x] What `article-drafts.ts` already guarantees still holds, with its tests passing: leaving the sheet during the first save, moving it to another pane during the first save, and a session that opens read-only each lose nothing.
- [x] The Report says whether an IME composition in progress survives the first save, and why.
- [x] `cd app && bun run check` passes, and `bun run build && bun run measure:layers` reports 0 px.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Fix the cause, which is that the article's editor is replaced while the writer types. Prefer a design with no replacement: one editor for the article's prose for as long as its sheet is open, whether the document is stored before the writer can type or the document's session takes over the draft's own editor. Making the gap shorter (keeping the draft mounted a little longer, focusing sooner) is not enough on its own, because a slow device widens it again. If you conclude that a replacement cannot be avoided, the replacement and the focus must happen in one synchronous step, and the Report says why.
- Reproduce before you change anything. The verifier's evidence is in the Goal; its input came through one continuous typing action, so the script's typing must not wait between keys.
- `architecture.md` §5 of `worldcrafter-ux8o` (a linked record owns its name) and the split shell's one-editor rule (`live` in `ArticleProse`) still apply.
- Reviewer: this item changes how a writer's first words are stored. Check the failure paths (the first write refused, the session failing to open, a read-only tab) as closely as the happy path.

## Scope

`app/src/app/article.tsx`, `app/src/app/article-drafts.ts`, their tests, `app/src/workspace/` if a session must take an existing editor, and the new script with its `package.json` command. No change to scenes, to the storage contract's record shapes, or to the `worldcrafter-*` storage names.

## Report

A writer's first words in a new article now all arrive. The cause was the one the Goal named: the Article sheet replaced the draft's editor with the document session's editor, rendered nothing while that session loaded, and focused again in a later effect. Nothing now replaces the editor. The document's session takes over the draft's own editor, so the sheet keeps one mounted, focused editor from the first keystroke on.

### How

- `SessionOptions.editor` (`app/src/workspace/document-session.ts`): a session can take over an editor the writer is already typing in instead of making its own. It rewires the editor's change reporting to itself (`ChangePlugin`, now exported from `app/src/editor/document-editor.ts`, a one-word change outside the listed scope) and saves whatever the editor holds beyond the stored content. A read-only session never takes it, since it could not save it.
- `Workspace.provideEditor(documentId, editor)` (`app/src/workspace/workspace.ts`): offers the editor to the document's next session that can save. `article-drafts.ts` makes the offer before the first write, under the document id it is about to store, so no session of that document can load without it. A refused write withdraws it. A session that opens read-only (`no_snapshot`) leaves the offer standing for the next one, as before.
- `adopt` in `article-drafts.ts` no longer copies the draft into another editor. It checks that the session took the draft's editor, and throws if a writable session loaded without it, because that would be a bug. The copy, the `handed` store and `takeFocus` are gone.
- `ArticleProse` renders one `WritableProse`, keyed by the article and not by its document, whenever the pane is live and the tab can write. It shows the session's editor once that is open, and the draft's editor until then. Those are the same object, so the `<Plate>` and its `contenteditable` stay mounted with the caret. Read-only tabs and mirror panes are unchanged (`HeldProse`). The one-editor rule (`live`) and the record-owns-its-name rule are untouched.
- Round 1: a later change of the article's link no longer reuses the editor. `WritableProse` keeps its editor across a change of link only when the newly linked document is the one its own draft stored (`ArticleDrafts.documentOf`). An unlink shows a fresh, writable draft, and linking another document shows that document's prose. Stored drafts now wait in a map by document, not by article (`pending(documentId)`), so the article's next draft never picks up one that belongs to an old document. The sheet also ignores a held session of a document the article no longer links, for the one render before its hold follows the new link. Two app tests cover unlinking: opened on an existing document, and after a first save. Each types afterwards and checks the new link, the new document's prose and the detached document, which stays unchanged. Both tests fail on round 1's code.
- A hole the change would otherwise open: after its hand-off saves, `articleDrafts` used to release its hold on the session. If a sheet still showed the editor without holding the session itself (its own load failed, or the bible had not re-read yet), the session would be disposed and later keys would go into an editor nobody saves. `ArticleDrafts.show(editor)` now marks the draft as shown, and the hand-off keeps its hold until no sheet shows the editor.

### Reproduction script: `bun run check:first-prose`

`app/scripts/first-prose.ts` serves `app/dist/` on a free port, opens a fresh headless Chrome profile on the real world (not `?demo`), and uses Home's "New article" to add "Saltcombe". It clicks the empty prose with the mouse, then types 288 characters with one paragraph break. Each key is sent on a 12 ms clock without waiting for the page. It then compares the editor's blocks and the stored document's blocks (read from IndexedDB) with what was typed, at 1280×900 and at 1440×900, and exits.

The typing runs on a clock because a burst of all keys at once does not reproduce the bug: every key landed in the draft before the first write finished, and `6c0f69e` passed. A typist's keys arrive spread over time and straddle the write, which the clock reproduces.

On `6c0f69e` (built in a temporary worktree, same script), two runs:

```
window 1280,900: typed 288 characters
  editor: 285 kept, ["Saltbe sits where the river meets the sea, ...","Its people distrust anyone ..."]
  stored: 285 kept in 1 document(s), ["Saltbe sits where the river meets the sea, ...", ...]
  FAIL: the editor lost or reordered writing
  FAIL: the stored document lost or reordered writing
window 1440,900: typed 288 characters
  editor: 285 kept, ["Saombe sits where ...", ...]
  stored: 285 kept in 1 document(s), ["Saombe sits where ...", ...]
  FAIL: ...
FAIL

window 1280,900: typed 288 characters
  editor: 284 kept, ["Sambe sits where ...", ...]
  stored: 284 kept ...
window 1440,900: typed 288 characters
  editor: 286 kept, ["Sacombe sits where ...", ...]
  stored: 286 kept ...
FAIL
```

With the fix (three runs before the last commit, one after, all the same):

```
window 1280,900: typed 288 characters
  editor: 288 kept, ["Saltcombe sits where the river meets the sea, a grey town of slate roofs and narrow stairs. Gulls work the harbour from the water at dawn, and the boats come in heavy with herring and gossip.","Its people distrust anyone from upriver, and say the tide keeps better time than the abbey bell."]
  stored: 288 kept in 1 document(s), [same two paragraphs]
window 1440,900: typed 288 characters
  editor: 288 kept, [same]
  stored: 288 kept in 1 document(s), [same]
PASS
```

The keys lost on `6c0f69e` are the ones typed between the first write and the session taking over, a few characters into the first word at this pace. The verifier lost more because its keys came slower relative to the write.

### Tests

In `app/src/app/article.app.test.tsx`:

- "typing at every step of an article's first save keeps every key in one focused editor" uses storage that holds the first document write and then the session's load. It types at the caret before the write, during it, after the bible shows the document, while the session loads, and after the session opens, including one paragraph break. At each step it checks one `.prose`, the same element, `contenteditable="true"` and `document.activeElement`. It ends with the caret at `[1,0]:12`, the session's editor being the draft's, and the stored blocks `["Grey stone.", "Gulls wheel."]`. On the old `article.tsx` and `article-drafts.ts` it fails at "after the bible shows the document", with no editor rendered.
- "moving an article to another pane during its first save loses nothing" splits during the held write, types in the right pane, then lands the write and reloads.
- "an article sheet left open while its first document can't load keeps writing, and saves it once storage recovers" covers the hole above: with `show` disabled it fails on unsaved writing.

The existing guarantees still pass unchanged: leaving the sheet during the first save, and a hand-off whose load or snapshot fails (a session that opens read-only). In `app/src/workspace/workspace.test.ts`, a new test checks that a read-only session leaves an offered editor, the next writable session takes it and saves what it holds, it is taken only once, and a withdrawn offer is not taken.

### IME composition

A composition in progress survives the first save. The editor's element is never unmounted or replaced, and the session taking it over only changes where the editor reports its changes. Composed text that is not yet committed lives in the browser's own DOM selection, and nothing in the first save touches that DOM. The save reads `editor.children` and writes storage, and the re-render adds a status line beside the editor, not inside it. I checked this with Chrome's own IME through DevTools (`Input.imeSetComposition`, then `Input.insertText` to commit), using a variant of the script. It types "Grey", which starts the first write, then holds a composition of "かな" open for 1.5 s while the write lands and the session loads, then commits and types " stone.". With the fix, the composition is still on screen mid-save, focus is still in `.prose`, and the editor and the stored document both read "Greyかな stone." in both windows. On `6c0f69e` the same run lost a key ("Greかな stone.") at 1280px. One limit: the variant is not committed, and it uses DevTools' synthetic IME, not an OS input method.

### Checks

- `cd app && bun run check` passes: tsc, Biome, and 2022 tests, 0 failing.
- `bun run build && bun run measure:layers` reports "largest prose movement: 0 px" in all three layouts. The slowest toggles take 15.7, 32 and 32.1 ms.

### Left as it was

- If a sheet opens on the article after the session has taken the draft but before the bible re-reads, `articleDrafts.editor` makes a fresh draft. Words typed there are stranded and unsaved: `addArticleDocument`'s guard refuses a second document, so nothing is stored twice. This predates the change. The reviewer filed it as `worldcrafter-m0mw`.
- If a session opens read-only (`no_snapshot`) while the sheet is open, the sheet shows that session's read-only editor, and the draft keeps the newer writing with its problem shown, as before. That is the one place the editor is still replaced, and only on a failure path where typing could not be saved anyway.

### Responses

- 1-y621.1: fixed in 8e817ddfd1f9e6475fbc8243856cb80e798de4ca
