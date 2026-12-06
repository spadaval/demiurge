---
schema: atelier.item
schema_version: 3
id: worldcrafter-58ir
title: Decide whether Import JSON may replace a world that already has content
status: open
mission: null
labels:
- needs-human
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

## Done when

- [ ] Sumeet has said whether Import may replace a world with content and under what safeguard, the answer is recorded in `DESIGN.md`, and `needs-human` is removed.
- [ ] If yes: the replace is built as decided, atomic on both storage adapters, with a test that a failed import leaves the old world intact.

## Scope

In: the decision, and then the import path in `app/src/storage/world-file.ts` and the Settings sheet. Out: several worlds and a world switcher.
