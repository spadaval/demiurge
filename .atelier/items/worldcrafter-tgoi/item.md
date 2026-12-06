---
schema: atelier.item
schema_version: 3
id: worldcrafter-tgoi
title: Keep every keystroke when a new article's first prose becomes a document
status: building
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

- [ ] A script in `app/scripts/`, run by a `package.json` command named in the Report, drives headless Chrome against the built app in a fresh non-demo world: it makes an article, types at least 200 characters and one paragraph break into the empty prose in a single continuous action, and finds every character in the editor and in the stored document. It serves `app/dist/` itself and exits when done. It fails on `master` at `6c0f69e` and passes with the fix; the Report quotes both runs.
- [ ] From the first keystroke until the document is saved, the article's prose always has one focused, writable editor. A test with storage that answers slowly types at every step of the first save (before the write, during it, after the bible shows the document, while the session loads) and finds all of it saved, in order, with the caret where the writer left it.
- [ ] What `article-drafts.ts` already guarantees still holds, with its tests passing: leaving the sheet during the first save, moving it to another pane during the first save, and a session that opens read-only each lose nothing.
- [ ] The Report says whether an IME composition in progress survives the first save, and why.
- [ ] `cd app && bun run check` passes, and `bun run build && bun run measure:layers` reports 0 px.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Fix the cause, which is that the article's editor is replaced while the writer types. Prefer a design with no replacement: one editor for the article's prose for as long as its sheet is open, whether the document is stored before the writer can type or the document's session takes over the draft's own editor. Making the gap shorter (keeping the draft mounted a little longer, focusing sooner) is not enough on its own, because a slow device widens it again. If you conclude that a replacement cannot be avoided, the replacement and the focus must happen in one synchronous step, and the Report says why.
- Reproduce before you change anything. The verifier's evidence is in the Goal; its input came through one continuous typing action, so the script's typing must not wait between keys.
- `architecture.md` §5 of `worldcrafter-ux8o` (a linked record owns its name) and the split shell's one-editor rule (`live` in `ArticleProse`) still apply.
- Reviewer: this item changes how a writer's first words are stored. Check the failure paths (the first write refused, the session failing to open, a read-only tab) as closely as the happy path.

## Scope

`app/src/app/article.tsx`, `app/src/app/article-drafts.ts`, their tests, `app/src/workspace/` if a session must take an existing editor, and the new script with its `package.json` command. No change to scenes, to the storage contract's record shapes, or to the `worldcrafter-*` storage names.
