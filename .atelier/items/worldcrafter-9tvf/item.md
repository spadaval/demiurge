---
schema: atelier.item
schema_version: 3
id: worldcrafter-9tvf
title: Expose World Wiki folder, article, and backlink commands/queries as typed Story Agent tools
status: open
mission: worldcrafter-ux8o
labels:
- agent
- wiki
priority: medium
blocked_by:
- worldcrafter-htym
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.355804917Z
---

## Goal

Keep human and Story Agent on the exact same commands: add pure commands and native typed LLM tools in `app/src/story/commands.ts` and `app/src/story/tools.ts` for creating/renaming/moving/deleting Wiki folders, creating/updating non-actor world entities, linking/creating a Plate prose article (`documentId`), and querying bidirectional `entityBacklinks`.

Owed to the Outcome: headless Story Agent sessions can organize World Wiki folders, create/link articles for places/cultures/magic systems/characters, and query where any entity or atomic `Fact` appears in the manuscript. Detailed checklist to be refined by the mission lead once `worldcrafter-htym` lands.

## Done when

- [ ] Pure commands and typed Story Agent tools cover Wiki folder CRUD/move, non-actor entity CRUD, article `documentId` linkage, and `entityBacklinks` queries with validation and headless runner tests.
- [ ] `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.

## Scope

In: `app/src/story/commands.ts`, `app/src/story/tools.ts`, and tool/agent tests. Out: Wiki UI (`worldcrafter-v21q`) and sidebar tree (`worldcrafter-ejbb`).
