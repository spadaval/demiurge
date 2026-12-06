---
schema: atelier.item
schema_version: 3
id: worldcrafter-9tvf
title: Expose World Wiki folder, article, and backlink commands/queries as typed Story Agent tools
status: in_review
mission: worldcrafter-ux8o
labels:
- agent
- wiki
priority: medium
blocked_by:
- worldcrafter-htym
implementers:
- thread:delegated-task:command%3Amcp%3A476d4498-9042-45e7-9162-0fe269ee893a%3Adelegate-task%3A2d90974b-0065-478d-87cc-36d0084ceff1
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.355804917Z
---

## Goal

Keep human and Story Agent on the exact same commands: add pure commands and native typed LLM tools in `app/src/story/commands.ts` and `app/src/story/tools.ts` for creating/renaming/moving/deleting Wiki folders, creating/updating non-actor world entities, linking/creating a Plate prose article (`documentId`), and querying bidirectional `entityBacklinks`.

Owed to the Outcome: headless Story Agent sessions can organize World Wiki folders, create/link articles for places/cultures/magic systems/characters, and query where any entity or atomic `Fact` appears in the manuscript. Detailed checklist to be refined by the mission lead once `worldcrafter-htym` lands.

## Done when

- [x] Typed Story Agent tools in `app/src/story/tools.ts` call the pure commands `worldcrafter-htym` landed, with the same validation and an error the model can act on: `addFolder`, `renameFolder`, `moveFolder`, `removeFolder`; `addEntity`, `updateEntity`, `removeEntity` for the non-actor kinds; `fileArticle` for an actor, object or entity; and `setArticleDocument` to link or unlink an article's document.
- [x] A query tool returns `entityBacklinks(story, ref)`: the scenes in telling order with their link kinds, and the facts, events, drives and open questions that name the ref.
- [x] One pure function in `app/src/story/wiki.ts` gives a new record's default folder by kind: `person` → People, `organization` → Organizations, `place` → Places, `culture` → Cultures, `magic_system` → Magic, `object` → Objects, and the top level for `technology`, `natural_law`, `species` and `note`, or when that starter folder no longer exists. A record the agent adds without naming a folder is filed there; naming `null` puts it at the top. `worldcrafter-v21q` uses the same function for the human's new article (plan review `1-pw7v.9`).
- [x] `show` on an actor, object or entity says which folder it is in and whether it has an article document.
- [x] A headless runner test has an agent session add a nested folder, add a place into it, move it, link a document, and query its backlinks; tool tests cover each refusal (unknown folder, a folder moved inside itself, a document another article or scene links).
- [x] `cd app && bun run check` passes.

## Lead notes

- Tools create no Plate document and write no prose in this item (plan review `1-pw7v.10`). They link an existing document with `setArticleDocument`, as `setSceneDocument` does for scenes; the article sheet creates a document on demand when a writer opens it. The agent reading and writing article prose is `worldcrafter-h0zg`.
- The Goal's "linking/creating a Plate prose article" therefore means linking.
- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.

## Scope

In: `app/src/story/commands.ts`, `app/src/story/tools.ts`, and tool/agent tests. Out: Wiki UI (`worldcrafter-v21q`) and sidebar tree (`worldcrafter-ejbb`).

## Report

The story agent can now organize the World Wiki through the same commands the human uses. Commit `dc8826a`; `cd app && bun run check` passes (1885 tests, tsc and Biome clean).

What changed:
- `app/src/story/tools.ts` registers a mutation tool for each of the nine wiki commands (`addFolder`, `renameFolder`, `moveFolder`, `removeFolder`, `addEntity`, `updateEntity`, `removeEntity`, `fileArticle`, `setArticleDocument`). `MUTATIONS` is now keyed by every `StoryCommandType`, so the compile-time check that a schema matches its command covers them, and a new command can't be left out of the tools.
- Two new query tools: `backlinks` returns `entityBacklinks(story, ref)` (scenes in telling order with their link kinds, then facts, events, drives and open questions), and `wiki` returns the folder tree with folder IDs and the articles in each. I added `wiki` beyond the Done when lines because the agent otherwise has no way to learn folder IDs other than guessing `starter-people`; every folder argument's description points at it.
- `defaultFolder(story, kind)` in `app/src/story/wiki.ts` gives the starter folder by kind (People, Organizations, Places, Cultures, Magic, Objects), or null for technology, natural law, species and note, or when that folder was removed. Migration now uses it too, so there is one rule.
- `addActor`, `addObject` and `addEntity` take an optional `folderId`. The default is applied inside the command, not the tool, because only the command sees the story. So every caller gets it: the agent, the CLI and the human UI (`worldcrafter-v21q` gets it for free when it adds through these commands). An unknown folder is refused as `unknown_id`, as `fileArticle` refuses one.
- `show` on an actor, object or entity adds `folder: People (starter-people)` or `folder: none (top level)`, and `article document: <id>` or `article document: none`. The CLI shares the query, so one CLI test expectation gained those lines.

Tests: `tools.test.ts` covers each tool, default filing, `show`, `backlinks`, `wiki`, and the refusals (unknown folder on four tools, a folder moved inside itself and inside its own child, a document another article or a scene links, filing a non-article). `runner.test.ts` runs a headless agent session that adds a nested folder, adds a place into it, moves the folder, links a document, links a scene, then queries backlinks and `show`. `wiki.test.ts` tests `defaultFolder` directly and through the add commands.

For the reviewer:
- `commands.ts` now imports `defaultFolder` from `wiki.ts`, which already imported `redirectArticle` from `commands.ts`. That is an import cycle. It is safe because neither module uses the other's exports at load time, only inside functions. Breaking it would mean moving `redirectArticle` and its helpers, which I judged worse.
- The CLI's registry keeps excluding the wiki commands. I renamed `ToolCommandType` to `CliCommandType` to say so, and filed `worldcrafter-ao75` (in this mission) to add them to the CLI and remove the type.
- Default filing changes `addActor`, `addObject` and `addEntity` for any world that has starter folders: a record with no folder named now lands in its starter folder rather than at the top. No existing test depended on the old behaviour.
