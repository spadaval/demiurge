---
schema: atelier.item
schema_version: 3
id: worldcrafter-kdz0
title: "Show history in the app itself: this page's in the sidebar, the world's in a tab, the past on the real pages"
status: open
mission: worldcrafter-9t1b
labels: []
priority: high
blocked_by:
- worldcrafter-f31n
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T18:10:28.254Z
---

## Goal

A writer can see what happened to a page or the whole world, look at any moment on the app's real pages, and go back to it. Sumeet asked for this on 2026-12-24. He found the Versions dialog tiny, its Show an info-dump, See the world then "a miniature shitty version of the entire app", and its plain Undo confusing.

## Ready for review

- [ ] This page's history is in the sidebar at the right.
- [ ] The whole world's history is a tab: changes at the left, what the chosen one touched at the right.
- [ ] Choosing a record opens its real page as it was at that moment, read-only, with the differences marked.
- [ ] Restore takes the page, or the whole world, back to the moment shown. Undo stays only where one agent turn is taken back.
- [ ] An agent's change shows when it was asked for and when it landed, not one span over both ("02:38 to 12:22").
- [ ] Everything the Versions dialog did with changes and moments is in the new places. The versions themselves move in worldcrafter-swgq.
- [ ] It looks right full-window at 4K and on the Z Fold 7's inner display.

## Scope

It brings `docs/rebuild/history.md` and what `PRODUCT.md` says of history up to date.

The lead completes this list once worldcrafter-f31n has landed. The shape of the change log stays as `docs/rebuild/history.md` has it. worldcrafter-m2op adds other devices' changes to these screens and waits for them; Sumeet agreed to that on 2026-12-24.

A trial on the demo world opened the whole app on a rebuilt moment, in memory and read-only, beside the live one. A real world's size is untried.
