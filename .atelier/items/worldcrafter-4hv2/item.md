---
schema: atelier.item
schema_version: 3
id: worldcrafter-4hv2
title: Keep browsing to one italic preview tab per pane
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- f14f75f2-d3f7-4e9e-bd1d-0829daa18624
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T01:18:02.293Z
---

## Goal

Let writers browse pages without filling the tab strip and keep pages they work on.

## Ready for review

- [x] Opening a new page replaces the one italic preview in that pane. Selecting an existing tab preserves it.
- [x] Double-clicking the tab or interacting with its page keeps it open in normal type.
- [x] Preview replacement respects split panes, saved tabs and document sessions. Tests cover browsing and keeping tabs.

## Scope

Workspace tabs, their presentation and navigation, tests and design notes.

## Report

Each pane reuses one italic preview. A single click on a tab selects it. Double-clicking its title, pressing Enter on its link, interacting with the page or its controls, moving it or splitting it keeps it open. Passive focus and scrolling leave it temporary. Existing saved tabs stay open and the workspace remembers new previews across reloads.

Replacing a document preview releases its session after saving, even when the load was still in progress. Back can still reach an unsent Talk draft. Explicitly closing that topic discards it.

From app/, `bun run check` passed TypeScript, Biome and 2,164 tests across 113 files. The rendered tests cover double-click, title input, single-click selection, keyboard and pointer interaction in merged panes and browsing history. The workspace tests cover preview replacement, movement, storage, edits and pending loads.

### Responses

- 1-fez5.1: fixed in a62833c4d68c5b1801e39289775d086ec6a67502
- 1-fez5.2: fixed in 4dc27668e43e02549cd757273b4775901366646b
