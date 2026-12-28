---
schema: atelier.item
schema_version: 3
id: worldcrafter-wh8d
title: Give the Fold an Undo and Redo for typing
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T14:27:00.518Z
---

## Goal

On the Galaxy Z Fold, with touch only, a writer has no visible way to undo typing. A fresh agent trying the beat editor on 2026-12-28 left "OOPS WRONG" in a beat's sentence and could only delete it by hand (`/home/supadava/beat-trial-2026-12-28/fold/024`). Moves, removals and unlinks have an Undo in their notice; typing has nothing, because the editor's undo is on Ctrl+Z. This was so before mission `worldcrafter-whvh`.

Give the page an Undo and a Redo a finger can reach, for the editor's own stack, on a coarse pointer. See first how other writing apps on Android place them (above the keyboard, in the toolbar), and what `DESIGN.md` says about the bottom bar.

## Ready for review

- [ ] On the Fold's inner display with touch, typing in prose and in a beat's sentence can be undone and redone without a keyboard.
- [ ] The controls don't show on a fine pointer unless `DESIGN.md` is changed to say they should.
- [ ] `bun run build && bun run shots <dir>` passes, with the pictures looked at on both screens.
- [ ] `cd app && bun run check` passes.

## Scope

In: Undo and Redo controls for the editor's stack on touch.
Out: the co-author's Undo, History.
