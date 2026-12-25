---
schema: atelier.item
schema_version: 3
id: worldcrafter-6sjz
title: Make Main a name that moves, and drop the overwrite
status: open
mission: worldcrafter-mtnr
labels: []
priority: high
blocked_by:
- worldcrafter-9xrl
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T01:50:23.574Z
---

## Goal

Making a version Main moves a name and writes nothing to the world. What was Main stays as a version, and moving the name back undoes it. **Use this version as Main** no longer overwrites, and `base` and the count of Main's changes are gone. Decision 2 has the reasons.

## Ready for review

The lead writes this list once worldcrafter-9xrl has landed. It owes the mission's criteria 5 and 9, and the part of criterion 6 about the name reaching another device.

## Scope

In: every place that reads the ID `main` to mean Main (`architecture.md`, "Where `main` means Main"), the name itself and how it syncs, and the dialog's action.

Out: renaming the version whose ID is `main`, or any stored key.
