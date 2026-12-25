---
schema: atelier.mission
schema_version: 3
id: worldcrafter-n5hu
title: Brainstorm freely in story trees before any canon exists
status: open
labels: []
lead: mcp:launch:fdf08aafb67e482a528cd54a239e6a7ad281e93f61bdf973ea1d06af6478bc2e
planners:
- dfb4ff46-665c-48b4-90b6-a58dcbe4805c
ready: null
created_at: 2026-12-22T20:42:01.725Z
---

## Why

Sumeet asked for this on 2026-12-22. Demiurge has no good answer to the blank page. For early ideas Sumeet still goes back to Vibe Tavern and LM Studio, and both get in the way: Vibe Tavern only talks to characters and lists branches in a sidebar, and LM Studio is a chat interface that is hard to get a story out of.

Demiurge's own tools don't fill the gap. Versions forks the whole world, passage alternatives reword one passage, and the Scratchpad is a flat page that never offers anything back.

## Outcome

World, Manuscript and **Story trees** are the three kinds of thing in Demiurge. In a story tree the writer types what they want, a scene, a place, a magic system or a spread of premises, and the model writes it. They can go back to any point and take it another way, see the whole tree at once, and prune or regenerate any branch. Branches may contradict each other and the world. Nothing in a tree is canon.

When the writer is stuck they can ask for directions, which never get in the way otherwise. A tree can read the world, so its ideas fit. When the writer likes something, they tell the agent which parts to bring into the world. It does so at once, says what it changed, and one Undo takes it all back.

## Success criteria

1. **Branching keeps context clean.** Captured requests show that a new node sends its ancestors and nothing from a sibling branch. A question asked on a side branch never appears in a later request on another branch.
2. **Nothing is lost.** Trees survive reload, a JSON backup restored into a fresh world, switching Versions, a Git bundle round trip and simulated two-device sync. Regenerating keeps the earlier result, pruning a branch and removing a tree can be undone, and a stopped or failed generation keeps the writer's direction. Older builds refuse a file that holds trees and still open one that doesn't.
3. **Trees stay out of canon.** With trees present, manuscript order, word counts, download, Drafts, continuity checks and the context of ordinary writing and Talk requests are byte-for-byte what they are without them.
4. **World and Story access are separate.** With Use the World on and Use the Story off, captured requests hold relevant articles and no scene, event, drive or scene prose record. The writer can see exactly what will be sent and exclude any of it.
5. **Ideas reach the world.** From a fixture tree, the agent adds connected articles from two nodes on different branches, and planned scenes from one path, with no approval step. Each request lands whole or not at all, and one Undo reverses it and keeps later work. The tree's nodes are byte-for-byte unchanged after it, and each record created or updated links back to its nodes.
6. **It works from nothing.** In a browser where a model has been set up in any world, a writer goes from World home or the world chooser to a new tree and generates its first node without naming a world or filling in a form. With no model set up anywhere, they can still write, and nothing typed is lost while they add one.
7. **Suggestions stay optional.** A writer can ask for directions, choose, reject and ask again. Unchosen suggestions never appear in a captured writing request.
8. `bun run check` passes on each item and on assembled master. Local Chromium trials cover 320, 860 and 1,400 pixels with keyboard and simulated touch, including a 300-node tree. PRODUCT.md and DESIGN.md describe the result.

**For Sumeet to judge:** whether it beats Vibe Tavern and LM Studio for starting an idea, tried on real ideas with a real model. The first trial comes after worldcrafter-l8bu, before the rest is built.

**Not proven when this closes:** the quality of any given model's ideas, physical phones, Safari, and live multi-device sync.

## Scope

- **Enabler.** worldcrafter-zni2 stores trees safely.
- **First usable version.** worldcrafter-6ntl writes and branches. worldcrafter-l8bu shows the whole tree, prunes and regenerates. **worldcrafter-9tuz holds everything after this for Sumeet's trial.**
- **Delivery after the trial.** worldcrafter-34g9 adds World and Story access. worldcrafter-qy5b offers next directions. worldcrafter-04yg starts a tree from the start screen. worldcrafter-gkw1 brings chosen parts into the World. worldcrafter-acfb turns a path into planned scenes.

Out of scope:

- Branches that rejoin, conditions and variables. Those belong to branching manuscripts (backlog item worldcrafter-okm8).
- Freeform placement of cards. The tree lays itself out.
- Growing a tree from an existing scene, moving a tree between worlds, and finding tree text with Find.
- Importing from Vibe Tavern or LM Studio.

The choices behind this are in [decisions.md](decisions.md).

## Authority

Sumeet set the direction on 2026-12-22: a separate place in the world with optional world access, writer-led, with suggestions as an extra. The lead makes reversible engineering and layout decisions within `DESIGN.md`, and may change the order after the trial.

The items after worldcrafter-l8bu wait for worldcrafter-9tuz, which only Sumeet settles. Ask Sumeet before changing what is in a story tree's scope, before using credentials or spending on models, and before anything that could lose data. Tests use simulated providers. No dev servers, watches or skipped checks.

## Plan responses

- 1-900r.1: fixed in 3057dff5bd22303b82350cdc5721eacc5ba2fce2
- 1-900r.2: fixed in 3057dff5bd22303b82350cdc5721eacc5ba2fce2
- 1-900r.3: fixed in 3057dff5bd22303b82350cdc5721eacc5ba2fce2
- 1-zvme.1: fixed in 3057dff5bd22303b82350cdc5721eacc5ba2fce2
- 1-zvme.2: fixed in 3057dff5bd22303b82350cdc5721eacc5ba2fce2
- 1-zvme.3: fixed in 3057dff5bd22303b82350cdc5721eacc5ba2fce2
- 1-zvme.4: fixed in 3057dff5bd22303b82350cdc5721eacc5ba2fce2
- 1-zvme.5: fixed in 3057dff5bd22303b82350cdc5721eacc5ba2fce2
- 1-zvme.6: fixed in 3057dff5bd22303b82350cdc5721eacc5ba2fce2
- 2-gtk9.1: fixed in aaef2b6eeb9fc39281644c4b05a75c9d5cb3c0ec
- 2-gtk9.2: fixed in aaef2b6eeb9fc39281644c4b05a75c9d5cb3c0ec
- 2-gtk9.3: fixed in aaef2b6eeb9fc39281644c4b05a75c9d5cb3c0ec
- 2-gtk9.4: fixed in aaef2b6eeb9fc39281644c4b05a75c9d5cb3c0ec

## Authorization

- Go-ahead from owner for the plan at cd9c1aef00cd68b5ada4696312643d98ca0aa747, relayed by dfb4ff46-665c-48b4-90b6-a58dcbe4805c, 2026-12-22T21:01:57.397Z: When you're done, launch a new Fable thread to implement it.
- Go-ahead from owner for the plan at 5f26d2ec151371d67cdf1b3d8d6d176e5b729f1d, relayed by dfb4ff46-665c-48b4-90b6-a58dcbe4805c, 2026-12-23T03:16:35.703Z: yes to all (including: story trees also apply ideas to the world directly, with undo)

## Result

Stopped after the first version. On 2026-12-24 Sumeet was asked whether the old story-tree trial could be closed, since "its idea is now in the manuscript, but four high-priority items still wait on it", and answered "Sure."

- **Built:** storing story trees, writing and branching, the whole-tree view, pruning and regenerating, and one list of what happens next (criteria 1 to 3 and 7, as each item's report shows).
- **Not built:** World and Story access (criterion 4), bringing ideas into the World or into planned scenes (5), and starting without naming a world (6). Those items are dropped.
- **Where the idea went:** the end of the last scene in the manuscript now asks what happens next (worldcrafter-ab2l and worldcrafter-szwu). Sumeet asked for that on 2026-12-23.
- **Left as it is:** the story tree page is still in the app. Sumeet gave no verdict on it.
