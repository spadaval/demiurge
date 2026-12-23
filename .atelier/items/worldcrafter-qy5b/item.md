---
schema: atelier.item
schema_version: 3
id: worldcrafter-qy5b
title: Offer next directions in a story tree without getting in the way
status: dropped
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by:
- worldcrafter-9tuz
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:30.175Z
---

## Goal

When the writer is stuck, the tree offers several ways to go next. The text box stays the main control, and suggestions never appear unless they are wanted (decision 3 of the mission).

## Done when

- [ ] The writer can ask for directions at any node, including an empty tree, where they are premises to react to.
- [ ] Each is one line. Choosing one puts it in the text box to edit or send, and generates nothing by itself.
- [ ] The writer can ask for more like one of them, or reject them all and say why. The next set takes that into account.
- [ ] Unused suggestions stay with their node after reload and never enter a later writing request.
- [ ] Suggesting automatically after each node is a setting, off by default.
- [ ] If no Brainstorm model is set or it is switched off, the page says so and links to Settings. It doesn't quietly use another model.
- [ ] A response that isn't a clean list still shows as usable text or a clear error, tested with malformed output.
- [ ] Local Chromium trials of asking, choosing and rejecting pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: suggestions with the Brainstorm model. Out: judging or ranking suggestions.

## Report

Dropped: Replaced by worldcrafter-68vn: Sumeet chose suggestions that go when the writer leaves the page, instead of ones stored with their node and put in the box.
