---
schema: atelier.item
schema_version: 3
id: worldcrafter-bdml
title: Keep the first typed character when replacing a selection across a placeholder
status: building
mission: null
labels: []
priority: high
blocked_by: []
implementers:
- mcp:4eb9966c-db1a-4193-9870-e3a1d3a3ad66
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T12:30:43.488Z
---

## Goal

Keep every letter when a writer replaces prose spanning a placeholder. In Chromium at 4f6357d, import the pinned lighthouse-v3.json as a new world, open Arrival, click the prose, press Ctrl+A and type “One storm broke across the dark water.” The first key leaves “O” on screen. The second leaves “n”. Saving and reloading keeps “ne storm broke across the dark water.” This happened at 320, 860 and 1,400 px with Bookkeeping open or closed. Inserting the whole string in one input event worked.

A paragraph followed by a placeholder and the reverse order each reproduce it. Two paragraphs, a placeholder by itself, and a placeholder between two paragraphs passed at 1,400 px. The failure also reproduces without a browser. In app/src/editor/document-editor.test.ts, use createDocumentEditor with a paragraph containing “old” and a placeholder containing “cue”. Select both blocks from [0, 0] offset 0 through [1, 0] offset 3. Call editor.tf.insertText("O") then editor.tf.insertText("n"). The first transform leaves “O” inside a placeholder. The second calls replacePlaceholder in app/src/editor/document-editor.ts and clears it as if it were the hint. With the placeholder first and the selection backward, both letters survive but the selected paragraph “old” remains.

## Ready for review

- [ ] Add a regression that fails before the fix. Replace a selection spanning a paragraph and a placeholder in both orders, one key at a time. Check the text, caret and block type immediately after the first and second keys, then save and reload.
- [ ] Check forward and backward selection, a single placeholder, ordinary paragraphs, insertion of a whole string, undo and redo. Keep the existing placeholder replacement and block identity rules. Try Arrival in Chromium at 320, 860 and desktop widths.
- [ ] Run `bun run check` in app.

## Scope

Editing, selection and regression tests. Keep the fixture, stored format and generation behavior unchanged.
