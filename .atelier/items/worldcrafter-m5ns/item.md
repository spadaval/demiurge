---
schema: atelier.item
schema_version: 3
id: worldcrafter-m5ns
title: Let the co-author's Undo work on the first press after typing in a beat
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T13:18:45.675Z
---

## Goal

After the writer types in a beat of an open scene, the first press of Undo or Redo on a co-author turn is refused with "Finish or stop the work on one of these documents first." A second press works, and nothing is lost. It was found while building `worldcrafter-vrfy` and was already so before that item; `app/scripts/undo-trial.ts` works around it by pressing again.

Find why the first press sees the document as busy (most likely an editor save still pending when Undo checks) and make Undo wait for that save or flush it, instead of refusing.

## Ready for review

- [ ] A test or the `check:undo` trial reproduces the refused first press on `master`, and passes with the fix without pressing twice.
- [ ] The second-press workaround is gone from `app/scripts/undo-trial.ts`.
- [ ] `cd app && bun run check` and `bun run build && bun run check:undo` pass.

## Scope

In: the co-author's Undo and Redo against an open editor with unsaved typing.
Out: the beat editor's own Ctrl+Z.
