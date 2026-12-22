---
schema: atelier.item
schema_version: 3
id: worldcrafter-34g9
title: Choose whether a story tree sees the World and the Story
status: open
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by:
- worldcrafter-l8bu
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:29.606Z
---

## Goal

A tree can produce ideas that fit the world without having to match the story. Each tree has two switches: **Use the World**, on by default, and **Use the Story**, off by default (decision 6 of the mission).

## Done when

- [ ] With only the World on, a captured request holds articles named in the path or direction, matched by name or alias, and no scene, event or other Story record.
- [ ] If the budget allows, the request also lists other articles by name and summary, so the model knows what exists. The list is the first thing dropped when space runs out.
- [ ] Turning the Story on adds the Story records in decision 6. Turning both off sends no world data at all.
- [ ] Before sending, the writer can see every article and section with its size and the reason it was included, and can pin or exclude any of them. Exclusions last for that tree.
- [ ] Trash and the Scratchpad are never sent.
- [ ] An empty world sends no empty headings and shows no warnings.
- [ ] `cd app && bun run check` passes.

## Scope

In: gathering world context for a tree, the switches and the context breakdown, reusing `app/src/context/`. Out: writing anything back to the world.

An article can mention plot events in its own text. Don't try to detect that. Showing the text and letting the writer exclude it is the answer for now.
