---
schema: atelier.item
schema_version: 3
id: worldcrafter-xoxn
title: 'Sidebar: move through the Story and Wiki trees with the arrow keys'
status: done
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T20:22:52.336943568Z
---

## Goal

`DESIGN.md` (Sidebar, Rows) says arrow keys move through the sidebar's trees as in a file tree: Up and Down move between rows, Left folds, Right unfolds. `worldcrafter-vv7s` built the Story tree and reused `worldcrafter-okua`'s Wiki tree with every row reachable by Tab, and did not build arrow-key movement because no Done when line asked for it. A writer using the keyboard tabs through every scene to reach the World section.

## Done when

- [ ] In the Story tree and the Wiki tree, Up and Down move focus between visible rows, Right unfolds a folded row or moves to its first child, and Left folds an open row or moves to its parent.
- [ ] Each tree is one Tab stop: Tab enters at the row last focused, or the active sheet's row, and Tab again leaves the tree.
- [ ] The trees carry the `tree` / `treeitem` roles with `aria-expanded` and `aria-level`, or the Report says why the present native buttons serve a screen reader better.
- [ ] Row actions (rename, move, delete, "+ Scene") stay reachable from the keyboard.
- [ ] Tests drive both trees by keyboard, and `cd app && bun run check` passes.

## Scope

`app/src/app/rail.tsx`, `app/src/app/wiki-tree.tsx`, `app/src/app/styles.css` and their tests. Not the Layers popover, which has its own arrow keys.

## Report

Done by 62a251ab (merged with worldcrafter-2gyr). app/src/app/rail-tree.tsx is the one tree behind the Manuscript, World and Story trees: one tab stop (tabIndex 0 on one row), Up/Down/Left/Right/Home/End, role tree and treeitem with aria-level and aria-expanded. Row actions are on the keyboard through F2, Delete, Alt+Up/Down and the Menu key. The test 'the arrow keys walk and fold the tree from one tab stop, and typing finds a name' in wiki-tree.app.test.tsx drives it; the Manuscript uses the same component.
