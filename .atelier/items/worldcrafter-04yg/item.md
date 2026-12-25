---
schema: atelier.item
schema_version: 3
id: worldcrafter-04yg
title: Start a story tree from the start screen without naming a world first
status: dropped
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by:
- worldcrafter-9tuz
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:30.738Z
---

## Goal

A new idea doesn't have a world yet, and asking for its name is one more blank page. One action opens an empty story tree inside a new world made for it.

## Done when

- [ ] **New story tree** on World home, in the world switcher and in the world chooser opens a focused text box with no form first. World home is what a normal launch shows.
- [ ] The new world gets a plain placeholder name that can be told apart from others like it and renamed as usual.
- [ ] The first node generates without visiting Settings if any world in this browser has a model, using the most recently opened one that does. Settings says where the copy came from, and changing it affects only this world.
- [ ] With no model anywhere, the writer can still write by hand, and a direction typed before setting one up is kept.
- [ ] API keys never appear in the new world's records, backup or Git bundle.
- [ ] Opening it several times without typing leaves at most one untouched world, which the next one reuses.
- [ ] If creation is interrupted or saving fails, recovery follows the existing world registry rules and loses nothing typed.
- [ ] Switching from a world with unsaved work follows the existing guards.
- [ ] Local Chromium trials of each entry point pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: world creation in `app/src/app/world-management.ts`, the chooser and the switcher. Follow decision 10 of the mission. Out: sharing one set of model settings between worlds, moving a tree to another world, and naming the world with a model.

## Report

Dropped: Dropped with the story-tree trial (worldcrafter-9tuz), which Sumeet agreed to close on 2026-12-24 because the idea moved into the manuscript (worldcrafter-ab2l, szwu). The start screen still has no way to begin without naming a world; file that afresh if it is wanted for the manuscript.
