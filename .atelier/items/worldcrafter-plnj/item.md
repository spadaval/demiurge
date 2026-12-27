---
schema: atelier.item
schema_version: 3
id: worldcrafter-plnj
title: Keep the caret at the new line position when an arrow follows Home or End
status: in_review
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

- [x] Reproduce the old offset with a mounted editor and keep a regression for each direction. Check the browser selection and the next two typed characters, undo, save and reload. Include Ctrl+Home and Ctrl+End.
- [x] Protect text entry before a render, composition, directional selections, link edges, adjacent blocks and Scratchpad selection handling. Repeat the keyboard sequences on a scene at 320, 860 and desktop widths in Chromium.
- [x] Run `bun run check` in app.

## Scope

Look at the [shared selection plugin](../../../app/src/editor/input-selection-plugin.ts) and [Scratchpad’s arrow handling](../../../app/src/app/scratchpad.tsx). Preserve Slate’s behavior when the node map is dirty. Keep world data, the Find shortcut and the stored document format unchanged.

## Report

An arrow pressed right after Home or End now goes on from there, and so does what is typed next. Slate reads the browser's caret at most once in 100 ms but moves a left or right arrow from its own copy, so the arrow started from the old place. `InputSelectionPlugin` now gives Slate the browser's caret before such an arrow.

- The same cause broke Ctrl+Home and Ctrl+End, a word jump after Home or End, an arrow that leaves a new selection, and an arrow soon after a click. All of them are fixed.
- It covers only the arrows Slate moves itself. The browser moves the caret for the other keys, and a sync could put it back.
- While Slate has a move the page has not rendered, as when an arrow is held down, its selection is left alone. Slate sets its node map dirty for moves too, so the existing check covers this. With that check taken out, the held-arrow test fails.
- The Scratchpad had its own copy of this fix for plain arrows, without that check. It is gone, and the Scratchpad uses the shared one.
- `bun run check:arrows` is new. In headless Chrome at 320, 860 and 1,400 px it tries 16 sequences in a scene and in the Scratchpad, all at once and two frames apart, with two letters typed after, Ctrl+Z, save and reload. It passes. On master 14 of the scene's 32 runs failed at each width, and it stopped there, so the Scratchpad was not tried on master.
- The fixture has a regression for each direction, and a control without the new hook fails at the first one.
- `bun run check:fast`, which runs the three parts of `bun run check`, passed, as did `check:settings`, `check:first-prose` and `check:undo`.
- Not tried: a Mac's line and word shortcuts, Safari, Firefox, right-to-left text, and a keyboard on a real Android device, where the hook also runs unless typed text is still waiting.
