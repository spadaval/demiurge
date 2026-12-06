---
schema: atelier.item
schema_version: 3
id: worldcrafter-ao75
title: 'Story CLI: add the World Wiki commands (folders, entities, fileArticle, setArticleDocument) and backlinks/wiki queries'
status: open
mission: worldcrafter-ux8o
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T18:28:29.137002557Z
---

## Goal

The story agent can edit the World Wiki since `worldcrafter-9tvf`, but the story CLI (`app/scripts/story.ts`) still can't: its edit registry is typed by `CliCommandType`, which leaves out `WIKI_COMMAND_TYPES`, and it has no `backlinks` or `wiki` query. Someone driving a world from the command line, or a test scripted through it, can't add a folder, file an article or see an article's backlinks. Close that gap so the CLI, the tools and the UI stay on the same commands.

## Done when

- [ ] `scripts/story.ts` has an edit for each of `addEntity`, `updateEntity`, `removeEntity`, `fileArticle`, `setArticleDocument`, `addFolder`, `renameFolder`, `moveFolder` and `removeFolder`, and `--folder <id|none>` on `add-actor`, `add-object` and `add-entity` (left out: `defaultFolder`).
- [ ] `CliCommandType` is gone: the CLI's registry is typed by every `StoryCommandType`, so a new command can't be left out.
- [ ] `backlinks <ref>` and `wiki` print what `backlinksQuery` and `wikiQuery` give.
- [ ] `scripts/story.test.ts` covers each, with a refusal for an unknown folder.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/scripts/story.ts`, `app/scripts/story.test.ts`, and `app/src/story/commands.ts` to drop `CliCommandType`. Out: the agent tools and the Wiki UI.
