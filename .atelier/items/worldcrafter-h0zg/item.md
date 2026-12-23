---
schema: atelier.item
schema_version: 3
id: worldcrafter-h0zg
title: Story agent reads and writes a Wiki article's prose
status: open
mission: null
labels:
- agent
- wiki
priority: medium
blocked_by:
- worldcrafter-9tvf
- worldcrafter-v21q
- worldcrafter-yx9v
implementers: []
ready: null
trivial: null
caused_by: worldcrafter-9tvf
created_at: 2026-12-06T18:19:41.572099198Z
---

## Goal

A Wiki article's prose is a Plate document linked from its record by `documentId`. The story agent's tools work on the story store: they can link a document to a scene or an article, and they read linked scenes' prose (`app/src/story/stored-prose.ts`), but they create no document and neither read nor write an article's prose. So an agent can create a place and its facts, yet the article a writer opens for it is empty, and what the writer wrote there is invisible to the agent.

`worldcrafter-9tvf` left this out on the lead's ruling (plan review `1-pw7v.10`): scenes work the same way today, and writing documents from story tools needs its own design for batching with the entity write, initial content, and the open editor's single writer.

## Done when

- [ ] The agent can read an article's prose where it reads a scene's, and `trace` and `mentions` cover article prose.
- [ ] The agent can create an article's document with initial prose, written in one storage batch with the link, and can replace or append prose without overwriting an edit an open editor has not saved.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/src/story/stored-prose.ts`, `app/src/story/tools.ts`, the storage batch, and tests. Out: the agent writing manuscript scene prose, which is generation's path.

## Notes

- 2026-12-22 [note] Editing prose that exists, including in an open editor, moves to worldcrafter-yx9v in mission worldcrafter-cele. Build this item on that path; what stays here is including article prose in `storedProse`, `trace` and `mentions`, and creating an article's document.
