---
schema: atelier.item
schema_version: 3
id: worldcrafter-rub3
title: Show the current manuscript total on World home as writing changes
status: open
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-skjo
- worldcrafter-pdd6
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:34.814Z
---

## Goal

Show the current world manuscript total on World home, using both the shared selection and the written-word rules. A reader can inspect or refresh a saved view. A writer can edit in another pane without seeing duplicated or obsolete totals.

## Ready for review

## Scope

Connect the two enablers through one workspace service. Preserve the classified pages and legacy aliases for Find. Overlay scene, article and loose draft sessions and the first unsaved article editor through adoption. Withhold stored generating segments until writer recovery saves and a fresh read confirms ready. Test a reader refresh and failed recovery save. Cover unsaved edits and failed saves, pending scene and article links, split and closed tabs, undo and alternative changes, delayed or failed reads, reconnect, moves, removal, restore, version and world changes. Reject stale completions. Make incomplete and approximate totals clear and recoverable. Avoid rereading the library per keystroke. Include app tests, a scale measurement and the product and design notes. Keep selection data out of persistent UI state.
