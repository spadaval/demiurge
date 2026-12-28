---
schema: atelier.item
schema_version: 3
id: worldcrafter-1orz
title: Keep the Undo notice from covering the controls beside it
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T17:49:05.655Z
---

## Goal

The notice that follows a change, with its Undo, sits over the bottom of the page for several seconds. On the pages mission `worldcrafter-whvh` added it covers the control a writer needs next: "Regenerate Director" after a simulation on both screens, and a rule's result beside Run on the Fold (`/home/supadava/demiurge-usability-2026-12-28/desktop/055`, `fold/018`, `036`, `043`). One stayed at least 13 seconds. Three items of that mission listed it as a known limit, and it is older than the mission: the notice covers part of the scene's bar on every page on the Fold.

Place the notice where it covers no control, or make room for it, once, for every page.

## Ready for review

- [ ] While the notice shows, no control of the page under it is covered, on 4K and on the Fold, with the co-author open and closed. `shots.ts` fails if one is.
- [ ] The notice still offers Undo for as long as it does now, and is still announced to a screen reader.
- [ ] `bun run build && bun run shots <dir>` passes, with the pictures looked at on both screens.
- [ ] `cd app && bun run check` passes.

## Scope

In: where the change notice sits and how the page makes room for it.
Out: what the notice says, and how long Undo is offered.
