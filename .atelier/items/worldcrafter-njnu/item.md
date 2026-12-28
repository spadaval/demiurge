---
schema: atelier.item
schema_version: 3
id: worldcrafter-njnu
title: Let a writer say where an event happens, and give the demo world people and places for its rules to check
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T17:49:04.438Z
---

## Goal

Mission `worldcrafter-whvh` gave an event a place, tags and a mark that the story must reach it (`TimeEvent.location`, `tags`, `canon`), and three starter world rules that read them. Only commands, the story CLI and the co-author can set those fields. A fresh agent trying World rules on 2026-12-28 added "Nobody is in two places at once", saw "Passing", and could not make it find anything: the event's page has When, Part of and Scenes, and no place, and no event in the demo world has anyone taking part (`/home/supadava/demiurge-usability-2026-12-28/desktop/019`, `020`). The same goes for a scene's `reliesOn` and an Etude's `trajectory`, which only the co-author can set.

Let a writer set an event's place, tags and fixed mark on the event's own page, as its other fields are set. And give the demo world enough people at events and places for events that each starter rule finds one thing in it, so a first look at World rules shows what a rule does.

## Ready for review

- [ ] On an event's page a writer can set and clear its place (an article), its tags and that the story must reach it, each as one change with Undo, on 4K and on the Fold.
- [ ] In the demo world each of the three starter rules, added and run, reports at least one finding that leads to a real place in the story.
- [ ] `bun run build`, then `bun run check:rules <dir>` and `bun run shots <dir>` pass, with the pictures looked at on both screens.
- [ ] `cd app && bun run check` passes.

## Scope

In: the event page's fields for place, tags and the fixed mark; the demo world's data.
Out: a scene's `reliesOn` and an Etude's `trajectory` by hand, unless they fall out for free; the rules engine.
