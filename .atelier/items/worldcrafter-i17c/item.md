---
schema: atelier.item
schema_version: 3
id: worldcrafter-i17c
title: Create and move articles and folders directly in the World wiki tree
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 9473af46-af10-48d7-9ca7-ef92ea6840e3
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T01:47:01.149Z
---

## Goal

Writers can see where a new page will go, create there by name and reorganize the World wiki without decoding icons.

## Ready for review

- [x] Creation works at the wiki level and inside a folder. Article type and destination are clear and name alone suffices.
- [x] The hierarchy and text actions are usable by mouse, keyboard and touch. Dragging folders and articles shows valid destinations, including the root.
- [x] Tests cover persisted moves and creation, invalid destinations and failed saves. The app passes bun run check.

## Scope

World wiki sidebar, Home shortcut, related styling, design guidance and tests. Keep the existing storage schema and story order.

## Report

The World wiki now puts creation first and offers the same actions inside each folder. An empty folder opens those actions directly. A new article in a subfolder of Places starts as a Place. In a custom folder without a matching starter ancestor it starts as a Note. Global creation still suggests People for a Person and shows the real destination. More exposes the names of the actions.

Dragging highlights valid folders and keeps a root target above the tree. Move offers those destinations by path. Both routes open the destination. Refiling keeps story order and does not change article type. A draft survives a drag and a disappearing destination. No persistent data changed format.

The app passed bun run check with 2,171 tests. I exercised the real app with Chromium and IndexedDB, including keyboard creation, Escape, moving to a folded destination, dragging during creation, moving to the root and the touch drawer at 360px. The keyboard check exposed a focus race. After fixing it I repeated the keyboard walkthrough, type check, lint on the changed files and all nine wiki tree tests. Touch was emulated. Other browser engines were not tested.

Round 1 found that a rename with no record changes waited indefinitely for a refresh. Focus now waits only when a command wrote records. I fixed both deferred findings in 342befa as well. Deleting an item focuses the parent or the toolbar, and creation buttons include their folder in the accessible name. I checked unchanged and changed names, deletion, moves and creation in Chromium, and bun run check passed all 2,172 tests.

### Responses

- 1-6cnb.1: fixed in 342befacbfc8752c0e24be09f716511b505fc224
