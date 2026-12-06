---
schema: atelier.item
schema_version: 3
id: worldcrafter-9tvf
title: Expose World Wiki folder, article, and backlink commands/queries as typed Story Agent tools
status: building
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

- [ ] Typed Story Agent tools in `app/src/story/tools.ts` call the pure commands `worldcrafter-htym` landed, with the same validation and an error the model can act on: `addFolder`, `renameFolder`, `moveFolder`, `removeFolder`; `addEntity`, `updateEntity`, `removeEntity` for the non-actor kinds; `fileArticle` for an actor, object or entity; and `setArticleDocument` to link or unlink an article's document.
- [ ] A query tool returns `entityBacklinks(story, ref)`: the scenes in telling order with their link kinds, and the facts, events, drives and open questions that name the ref.
- [ ] One pure function in `app/src/story/wiki.ts` gives a new record's default folder by kind: `person` → People, `organization` → Organizations, `place` → Places, `culture` → Cultures, `magic_system` → Magic, `object` → Objects, and the top level for `technology`, `natural_law`, `species` and `note`, or when that starter folder no longer exists. A record the agent adds without naming a folder is filed there; naming `null` puts it at the top. `worldcrafter-v21q` uses the same function for the human's new article (plan review `1-pw7v.9`).
- [ ] `show` on an actor, object or entity says which folder it is in and whether it has an article document.
- [ ] A headless runner test has an agent session add a nested folder, add a place into it, move it, link a document, and query its backlinks; tool tests cover each refusal (unknown folder, a folder moved inside itself, a document another article or scene links).
- [ ] `cd app && bun run check` passes.

## Lead notes

- Tools create no Plate document and write no prose in this item (plan review `1-pw7v.10`). They link an existing document with `setArticleDocument`, as `setSceneDocument` does for scenes; the article sheet creates a document on demand when a writer opens it. The agent reading and writing article prose is `worldcrafter-h0zg`.
- The Goal's "linking/creating a Plate prose article" therefore means linking.
- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.

## Scope

In: `app/src/story/commands.ts`, `app/src/story/tools.ts`, and tool/agent tests. Out: Wiki UI (`worldcrafter-v21q`) and sidebar tree (`worldcrafter-ejbb`).
