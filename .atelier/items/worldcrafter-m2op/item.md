---
schema: atelier.item
schema_version: 3
id: worldcrafter-m2op
title: See and undo another device's changes
status: open
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-avfl
- worldcrafter-m1ro
- worldcrafter-kdz0
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:05.408Z
---

## Goal

History reads as one history. On the phone the writer can see what the laptop's agent did an hour ago, and undo it.

## Done when

- [ ] The history of a document, a paragraph and the world lists every device's changes in one order, the same on every synced device, with who made each and on which device.
- [ ] Undoing another device's change works as worldcrafter-cphx's undo does, and the result reaches that device.
- [ ] Undoing the same change on two devices while apart ends with it undone once.
- [ ] A change made while apart reads as the writer made it, and a conflict it caused can be reached from it.
- [ ] While older history is still arriving, history says so.
- [ ] `cd app && bun run check` passes.
- [ ] A Show and Undo line already on screen under an agent's turn is right after sync rewrites the entry it reads. worldcrafter-cphx reads the log when the line is opened, and a line already open doesn't refresh.

## Scope

The lead completes this list once worldcrafter-m1ro has landed. The history screens are mission worldcrafter-cele's; agree changes to them with its lead.
