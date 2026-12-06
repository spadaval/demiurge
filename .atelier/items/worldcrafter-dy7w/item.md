---
schema: atelier.item
schema_version: 3
id: worldcrafter-dy7w
title: New scene puts the caret in the scene's title
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T21:01:44.081459556Z
---

## Goal

"+ Scene" and Home's "New scene" open the new scene with focus on the page, not in a field, so the writer has to click before typing. "+ Article" already focuses its name field. Noted by the `worldcrafter-c3b8` walkthrough and left for a behaviour change.

## Done when

- [ ] After "+ Scene" in the sidebar, Home's "New scene" and "Start the first scene", the caret is in the new scene's title field, and Enter or Tab from the title moves it to the first line of prose.
- [ ] Opening an existing scene does not move focus into its title.
- [ ] A scene opened in a pane that is not active does not take focus from the active pane.
- [ ] Tests cover each of the three entry points, and `cd app && bun run check` passes.

## Scope

`app/src/app/pages.tsx`, `app/src/app/rail.tsx` and their tests.
