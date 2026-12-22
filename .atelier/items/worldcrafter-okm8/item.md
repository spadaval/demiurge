---
schema: atelier.item
schema_version: 3
id: worldcrafter-okm8
title: "Branching manuscripts: every route is canon, and routes can rejoin"
status: open
mission: null
labels:
- needs-human
- feature
priority: low
blocked_by:
- worldcrafter-9vtb
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:27.345Z
---

## Goal

Support stories where the reader or player chooses, as in games. Every branch is canon, and all of them have to hold up. This differs from a story tree (mission worldcrafter-n5hu), where branches are alternatives and the author is choosing.

Sumeet asked on 2026-12-22 for this to be kept as an idea. Traditional linear stories remain the main focus. Pick it up when there is a real branching story to test it on, and plan it before anyone starts.

## Done when

- [ ] A plan agreed with Sumeet replaces this list.

## What we think so far

- **It is a graph, not a tree.** Routes rejoin and scenes get revisited.
- **Rejoining doesn't always need variables.** Some scenes work for every route. Where they don't, much of the state could be worked out from recorded events and who learned what, instead of flags set by hand. Running totals such as trust or money do need variables, and can come last.
- **The useful part is consistency across routes**, such as "the player can reach this scene without learning she is the heir".
- **The command to aim for:** "branch here, this character does X, Y happens, rejoin there, and propose the changes that follow." It depends on worldcrafter-9vtb.
- **A story tree could seed one**, with node directions becoming the reader's choices.

## Unknowns

- What "before this scene" means for the timeline, viewpoint knowledge, reader disclosures, counts and download when a scene has several routes to it.
- Whether to export to Twine or a similar format instead of building a player.
- How it compares with StorySplice and articy:draft X. A quick search on 2026-12-22 found AI-assisted branching editors, but none that described carrying a change through a rejoin. That search was not thorough.

## Scope

In: planning a branching manuscript as its own mission, once worldcrafter-9vtb has shown that changes can be traced along one route. Out: any change to story trees or linear manuscripts to prepare for it.
