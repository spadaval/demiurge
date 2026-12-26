---
schema: atelier.item
schema_version: 3
id: worldcrafter-r5p9
title: A writer can say which articles a scene involves, so backlinks work without the agent
status: done
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T21:01:43.979056633Z
---

## Goal

An article's "In the Manuscript" lists the scenes whose bible record names the article's entity. Only the story agent can write those links today. A writer who makes a world by hand, with no model, sees "No scene links it yet" on every article, however often a scene names the person or place. The `worldcrafter-c3b8` walkthrough could only show a backlink by adding scene links to an import file.

Automatic recognition of names in prose is `worldcrafter-eh1z` and is larger. This item is the small manual form: the writer says who and what a scene involves.

## Done when

- [ ] From a scene, a writer can add and remove an article as involved in the scene, through the existing story command the agent's tool uses, with no model set up.
- [ ] The article's "In the Manuscript" then lists the scene, and removing the link removes it, without a reload.
- [ ] The control follows `DESIGN.md`: sans apparatus in the gloss column or the scene's head, no vermilion, 0 px prose movement (`bun run measure:layers`). If `DESIGN.md` has no place for it, amend `DESIGN.md` in this item and say so in the Report.
- [ ] Tests cover adding and removing a link in a fresh non-demo world, and `cd app && bun run check` passes.

## Scope

The scene sheet in `app/src/app/` and the existing commands in `app/src/story/commands.ts`. No new record kinds, and no scanning of prose for names (`worldcrafter-eh1z`).

## Report

Done by the World section of a scene's Details (WorldLinks in app/src/app/sources.tsx) and by 6674c434 on the article's page. Tests: sources.app.test.tsx links and unlinks articles from the scene through setSceneActors and setSceneLinks, with no model; article.app.test.tsx, 'a scene is linked and unlinked where the article lists its scenes', shows the article's list follow without a reload. DESIGN.md ('The bar and the right column') describes both.
