---
schema: atelier.item
schema_version: 3
id: worldcrafter-58ir
title: Decide whether Import JSON may replace a world that already has content
status: done
mission: null
labels:
- settings
priority: low
blocked_by:
- worldcrafter-ah3e
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T18:50:04.859388844Z
---

## Goal

Settings → World File → Import JSON (`worldcrafter-ah3e`) reads a world file only into a world that holds nothing the writer made. The app has one world, so a writer who wants to restore an older export over a world with content cannot: the import refuses and points at Export. `DESIGN.md` (Settings) speaks of an import that says what it replaces before it does.

Replacing the writer's only world cannot be undone, so the mission lead left it out and put the choice to Sumeet. One way to do it safely: download an export of the current world first, ask for confirmation naming what goes, then clear and import in one atomic step.

## Decision

On 20 December 2026 the owner ruled out all in-place JSON import once multiple worlds are available. Always create a new world, even if the current world is empty. The writer can remove an old world separately. Merging imported material into existing worlds is out of scope.

## Done when

- [x] Record the decision and remove the needs-human label.
- [x] Record it in DESIGN.md with worldcrafter-wjxy. The switcher and import items worldcrafter-lelf and worldcrafter-ebkm own implementation.

## Scope

The decision rules out replacement. No destructive implementation is needed.

## Report

The owner ruled out all in-place JSON imports for multi-world. DESIGN.md records the decision at c95a650. The switcher (worldcrafter-lelf) must allocate a new world even when the current world is empty. Preview belongs to worldcrafter-ebkm.
