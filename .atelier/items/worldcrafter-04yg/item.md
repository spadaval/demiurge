---
schema: atelier.item
schema_version: 3
id: worldcrafter-04yg
title: Start a story tree from the start screen without naming a world first
status: open
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by:
- worldcrafter-l8bu
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:30.738Z
---

## Goal

A new idea doesn't have a world yet, and asking for its name is one more blank page. From the start screen, one action opens an empty story tree inside a new world made for it.

## Done when

- [ ] **New story tree** on the start screen and in the world switcher opens a focused text box with no form first.
- [ ] The new world gets a plain placeholder name that can be told apart from others like it and renamed as usual.
- [ ] Opening it and leaving without typing doesn't leave an empty world behind.
- [ ] If creation is interrupted or saving fails, recovery follows the existing world registry rules and loses nothing typed.
- [ ] Switching from a world with unsaved work follows the existing guards.
- [ ] `cd app && bun run check` passes.

## Scope

In: world creation in `app/src/app/world-management.ts`, the chooser and the switcher. Out: moving a tree to another world, and naming the world with a model.
