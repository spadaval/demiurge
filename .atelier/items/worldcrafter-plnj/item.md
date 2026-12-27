---
schema: atelier.item
schema_version: 3
id: worldcrafter-plnj
title: Keep the caret at the new line position when an arrow follows Home or End
status: building
mission: null
labels: []
priority: high
blocked_by: []
implementers:
- mcp:da01fdc9-8b92-48e5-88d0-647a5b9a09cd
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T23:30:32.620Z
---

## Goal

Type at the position the writer reached with Home and Right, or End and Left. In Chromium at a5600e6b I clicked at offset 5 in `Copper bells rang.` and pressed Home, Right and X. Home moved the browser caret to 0. Right received 0 on keydown but left the caret at 6 on keyup. I got `CopperX bells rang.` instead of `CXopper bells rang.` End moved to 18 and Left jumped to 4. I got `CoppXer bells rang.` instead of `Copper bells rangX.`

This happened with Home and End alone and with Control held for those keys at 320, 860 and 1,400 pixels. All 12 sequences failed immediately and all 12 failed with two animation frames between the first and second keys. In 24 controls I omitted either the arrow or the move to the boundary. All passed. Find was absent. The jump happens before text input.

## Ready for review

- [ ] Reproduce the old offset with a mounted editor and keep a regression for each direction. Check the browser selection and the next two typed characters, undo, save and reload. Include Ctrl+Home and Ctrl+End.
- [ ] Protect text entry before a render, composition, directional selections, link edges, adjacent blocks and Scratchpad selection handling. Repeat the keyboard sequences on a scene at 320, 860 and desktop widths in Chromium.
- [ ] Run `bun run check` in app.

## Scope

Look at the [shared selection plugin](../../../app/src/editor/input-selection-plugin.ts) and [Scratchpad’s arrow handling](../../../app/src/app/scratchpad.tsx). Preserve Slate’s behavior when the node map is dirty. Keep world data, the Find shortcut and the stored document format unchanged.
