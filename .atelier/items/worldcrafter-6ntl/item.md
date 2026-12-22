---
schema: atelier.item
schema_version: 3
id: worldcrafter-6ntl
title: "Write a story tree: say what you want, get it back, branch from anywhere"
status: building
mission: worldcrafter-n5hu
labels: []
priority: high
blocked_by:
- worldcrafter-zni2
implementers:
- thread:delegated-task:command%3Amcp%3Aecdcced7-617f-4dad-a466-18802f49c34a%3Adelegate-task%3A672510ba-96ee-4511-bf2b-9835bc30b637
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:28.487Z
---

## Goal

A writer opens a story tree, types what they want and gets it written. They can go back to any earlier node and take it somewhere else. This is the part LM Studio and Vibe Tavern get wrong: it should write the thing asked for, whatever kind of thing it is, instead of chatting about it.

## Done when

- [ ] Story trees appear in the sidebar beside Manuscript and World. A writer can create, open, rename, remove and restore a tree there.
- [ ] An empty tree is a focused text box. Sending a direction streams the result into a new node, and the box is ready for the next one.
- [ ] The path from the root to the current node reads as continuous text, with the writer's directions visible but quieter than the writing.
- [ ] From any node on the path, the writer can continue in a new branch and move between its branches.
- [ ] A captured request holds the ancestors' directions and text in order and nothing from other branches. If the path exceeds the model's context, the root and the nearest nodes are kept, and the page says what was left out.
- [ ] The default prompt works for a scene, a place, a set of rules, a character and a list of premises. The writer can read and edit it, and can inspect the request for any node.
- [ ] With trees in the world, captured writing and Talk requests are byte-for-byte what they are on a copy without trees.
- [ ] A Writing model set to raw completion gets a readable layout of the same path, tested beside the chat layout.
- [ ] The writer can edit a node's text by hand or write a node without a model. Later requests use the edited text.
- [ ] Stop keeps what arrived. A failure keeps the direction and offers a retry. Reload loses nothing already saved.
- [ ] When two devices edited one node, the node shows both texts. The writer can keep either, and the other copy is then dismissed by a new tree command that syncs. A recovered branch (decision 8) opens like any other first node and says why it was recovered.
- [ ] Read-only tabs can read a tree but not change it. Leaving during generation follows the existing departure guards.
- [ ] PRODUCT.md and DESIGN.md cover the new place, and `cd app && bun run check` passes.

## Scope

In: the page, its route and tab, and generation with the Writing model. Out: the zoomed-out tree, world access and suggestions, which are later items.

Added by the lead on 2026-12-22, after worldcrafter-zni2 landed:

- **Kept copies.** worldcrafter-zni2 keeps the losing text of a two-device edit as a `copy` record but has no command to dismiss one (`docs/rebuild/story-trees.md`). This item adds the command and the place the writer sees the copy.
- **Keep the layout easy to change.** Sumeet asked for a canvas or whiteboard and has been told the plan is a tree that arranges itself with the current path as readable text beside it, but hasn't seen it. Keep the page's arrangement in its own component and CSS block, apart from tree state, navigation and generation, so worldcrafter-l8bu and the trial can rearrange it without touching the rest.
- **Small fix to take along.** `readTree` in `app/src/trees/records.ts` checks `group.removed.nodes.includes(node.id)` for every node. Make it a `Set`, as `pruned` already is (deferred finding worldcrafter-zni2/1-oh0v.1).
