---
schema: atelier.item
schema_version: 3
id: worldcrafter-v1sa
title: Let a story tree's outline show whole ideas on the 4K window and the Fold
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T08:39:56.771Z
---

## Goal

A writer can tell the ideas in a story tree apart from its outline. Today nearly every row is cut off after a few words: on the Fold "What the price turns out to be" shows as "What the pri…", and on the full 4K window the column stays about 320 px wide beside some 2,200 px of empty page.

Found by the design review of worldcrafter-f31n on 2026-12-25, which judged pictures of the whole app at the two target sizes (worldcrafter-9t1b, decision 6).

## Ready for review

- [ ] At 3840 by 2160 no idea in the demo's story tree is cut off in the outline.
- [ ] At 875 by 971 with touch, upright and on its side, the demo's ideas can be told apart in the outline without opening them, also the ones nested deepest, and also with the co-author's sidebar open.
- [ ] A very long idea still leaves the outline easy to scan.
- [ ] The outline's keyboard moves, its row menus and its touch targets work as before, and `bun run check:story-trees` passes.
- [ ] Pictures of both sizes were looked at, and `bun run shots` passes.

## Scope

In: the outline column of a story tree's page (its width, wrapping and indent). Out: the tree's prose, and the list of trees in the app's own sidebar.
