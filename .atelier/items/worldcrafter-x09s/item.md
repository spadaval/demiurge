---
schema: atelier.item
schema_version: 3
id: worldcrafter-x09s
title: Bring one change from a version into another, with who made it and why
status: open
mission: worldcrafter-mtnr
labels: []
priority: high
blocked_by:
- worldcrafter-qmmy
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T01:50:24.291Z
---

## Goal

A writer can take one change out of a version and bring it into another: one agent turn of five, with its author, its request and its own Undo. Decision 6 has the reasons. The same rule is what an agent working beside the writer would use to land its work, which this item doesn't build.

## Ready for review

The lead writes this list once worldcrafter-qmmy has landed. It owes the mission's criterion 7.

## Scope

In: bringing one change across as a merge of three states (decision 6): the source before the change, after it, and the target now. In the target it is a new change with its own ID, the same author and request, and a link to where it came from.

Out: agents that run beside the writer or on a server, and bringing a change across that depends on another one not brought.
