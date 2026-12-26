---
schema: atelier.item
schema_version: 3
id: worldcrafter-swgq
title: Choose the version under the world's name instead of in a dialog
status: open
mission: worldcrafter-9t1b
labels: []
priority: high
blocked_by:
- worldcrafter-kdz0
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T18:34:04.716Z
---

## Goal

The version being written is shown under the world's name, and chosen there. Starting, renaming, archiving, comparing a version and using one as Main are reached from the same place, and the Versions dialog is gone.

## Ready for review

The lead writes this list once worldcrafter-kdz0 has landed.

## Scope

In: the selector, what is left of the dialog's work, and what `PRODUCT.md` says of versions. Out: the history itself, and syncing versions (worldcrafter-9xrl).

Wording, settled by worldcrafter-bdt3 on 2026-12-25: on screen and in the docs a version of the world is a **worldline**, and the default one is **Prime**. Here that makes the actions New worldline, Switch to this worldline and **Use this worldline as Prime**. Show names with `displayWorldlineName` and `openWorldlineName` (`app/src/storage/versions.ts`), never the stored name. The code keeps `WorldVersion` and `main`. "Version" is for accounts of an event and wordings of a passage (`docs/glossary.md`).
