---
schema: atelier.item
schema_version: 3
id: worldcrafter-m2op
title: Show which device made each change, on the new history screens
status: open
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-avfl
- worldcrafter-m1ro
- worldcrafter-kdz0
- worldcrafter-giw1
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:05.408Z
---

## Goal

History says which device made each change, and leads from a change to the conflict it caused. This is what is left of "See and undo another device's changes" after worldcrafter-giw1 took the listing and the undo on 2026-12-25. It waits for the history redesign (worldcrafter-kdz0), so that nobody builds it into screens that are about to be replaced.

## Done when

- [ ] Every change in the history of a document, a paragraph and the world says who made it and on which device.
- [ ] A change made while apart reads as the writer made it, and a conflict it caused can be reached from it.
- [ ] While older history is still arriving, history says so.
- [ ] A Show and Undo line already on screen under an agent's turn is right after sync rewrites the entry it reads. worldcrafter-cphx reads the log when the line is opened, and a line already open doesn't refresh.
- [ ] `cd app && bun run check` passes.

## Scope

The history screens are worldcrafter-kdz0's; agree changes to them with whoever leads it. Listing other devices' changes in one order and undoing them is worldcrafter-giw1.
