---
schema: atelier.item
schema_version: 3
id: worldcrafter-6ntl
title: "Write a story tree: say what you want, get it back, branch from anywhere"
status: in_review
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

- [x] Story trees appear in the sidebar beside Manuscript and World. A writer can create, open, rename, remove and restore a tree there.
- [x] An empty tree is a focused text box. Sending a direction streams the result into a new node, and the box is ready for the next one.
- [x] The path from the root to the current node reads as continuous text, with the writer's directions visible but quieter than the writing.
- [x] From any node on the path, the writer can continue in a new branch and move between its branches.
- [x] A captured request holds the ancestors' directions and text in order and nothing from other branches. If the path exceeds the model's context, the root and the nearest nodes are kept, and the page says what was left out.
- [x] The default prompt works for a scene, a place, a set of rules, a character and a list of premises. The writer can read and edit it, and can inspect the request for any node.
- [x] With trees in the world, captured writing and Talk requests are byte-for-byte what they are on a copy without trees.
- [x] A Writing model set to raw completion gets a readable layout of the same path, tested beside the chat layout.
- [x] The writer can edit a node's text by hand or write a node without a model. Later requests use the edited text.
- [x] Stop keeps what arrived. A failure keeps the direction and offers a retry. Reload loses nothing already saved.
- [x] When two devices edited one node, the node shows both texts. The writer can keep either, and the other copy is then dismissed by a new tree command that syncs. A recovered branch (decision 8) opens like any other first node and says why it was recovered.
- [x] Read-only tabs can read a tree but not change it. Leaving during generation follows the existing departure guards.
- [x] PRODUCT.md and DESIGN.md cover the new place, and `cd app && bun run check` passes.

## Scope

In: the page, its route and tab, and generation with the Writing model. Out: the zoomed-out tree, world access and suggestions, which are later items.

Added by the lead on 2026-12-22, after worldcrafter-zni2 landed:

- **Kept copies.** worldcrafter-zni2 keeps the losing text of a two-device edit as a `copy` record but has no command to dismiss one (`docs/rebuild/story-trees.md`). This item adds the command and the place the writer sees the copy.
- **Keep the layout easy to change.** Sumeet asked for a canvas or whiteboard and has been told the plan is a tree that arranges itself with the current path as readable text beside it, but hasn't seen it. Keep the page's arrangement in its own component and CSS block, apart from tree state, navigation and generation, so worldcrafter-l8bu and the trial can rearrange it without touching the rest.
- **Small fix to take along.** `readTree` in `app/src/trees/records.ts` checks `group.removed.nodes.includes(node.id)` for every node. Make it a `Set`, as `pruned` already is (deferred finding worldcrafter-zni2/1-oh0v.1).

## Report

A writer can now open a story tree, say what they want, get it written, and take any earlier point somewhere else. Story trees are the third place in the sidebar, each opening as an ordinary tab at `/tree/<id>`.

How each part was checked:

- **The page:** `app/src/app/story-trees.app.test.tsx` drives the real page against a stub model server: asking, branching, the request panels, a path that is too long, Stop and Escape, failure and retry, reload, editing by hand, two devices' edits, recovered branches, the sidebar, read-only tabs and the departure guards.
- **Requests:** `app/src/trees/request.test.ts` tests the chat and raw completion layouts side by side, and what is left out or shortened in each.
- **Settling two edits:** `store.test.ts` for the command, and `sync.test.ts` through the real Worker handler for the choice reaching both devices.
- **Trees stay out of canon:** `isolation.app.test.tsx` now also has the model write a node through the app before it compares the two worlds.
- **The default prompt:** I ran it once for each of the five kinds through the `claude` CLI with `claude-haiku-4-5`. Each answer was the piece itself, with no chat around it. That is one hosted chat model and one try each. It has not been tried on a local model or with raw completion.
- **In Chrome:** a one-off script used the built app at 320, 860 and 1400px. It found that bringing a new node into view also scrolled the whole workspace at 320px, which is fixed. The script is not committed, and happy-dom has no layout, so no test guards that.
- **The full check:** types, lint and all tests pass. I ran the three parts of `bun run check` side by side, with the tests in four groups, not as the one command.

Choices to review:

- The direction is saved as a node with no text before anything is sent. That is why a failure or a reload can't lose it, and why Try again can work after a reload.
- Try again fills an empty node in place. If some text had arrived, it writes a new branch beside it and keeps the old one.
- Each node's request is kept in the existing `requests` collection, under an ID made from the tree and node, so the node record didn't change.
- The instructions apply to every tree of a world, and are kept in the browser. They don't travel with backups or sync.
- Tree text has no vermilion, because that colour marks AI text inside the manuscript. DESIGN.md says so.
- Where the parts of the page sit is only in `story-tree-layout.tsx` and the Arrangement block of `story-tree.css`.

For later items:

- **worldcrafter-l8bu:** if a node was edited on two devices and its branch is then pruned, its second text isn't shown while the branch stays pruned. Nothing is lost, and nothing in the app prunes yet.
- If the connection drops just as a direction is being saved, sending it again can leave an empty node beside the new one. The writer can use or ignore it, but can't delete it until pruning has a control.
- `readTree` now uses a `Set` for removed nodes, so deferred finding worldcrafter-zni2/1-oh0v.1 can be settled.
