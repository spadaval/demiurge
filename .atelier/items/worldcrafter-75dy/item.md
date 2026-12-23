---
schema: atelier.item
schema_version: 3
id: worldcrafter-75dy
title: "Rebuild the story tree page: one piece at a time, a file-tree outline, one-click actions"
status: changes_requested
mission: worldcrafter-n5hu
labels: []
priority: medium
blocked_by: []
implementers:
- dfb4ff46-665c-48b4-90b6-a58dcbe4805c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T04:25:27.430Z
---

## Goal

A writer can use a story tree without having it explained. Sumeet tried the first version and rejected the whole page: the drawn map was far too large for what a file tree does, common actions took several presses, Regenerate opened a form, settings sat beside the text, there were no icons, and Prune looked casual and seemed to have no undo.

## Ready for review

- [x] The page is an outline like a file tree, one open piece, and a box for what comes next. The drawn map and the page that ran a whole path together are gone, with their code.
- [x] Regenerate writes another version in one press. Changing the request is a separate act: press the request, change it, press Enter.
- [x] Instructions, Next request and what was sent are three views of one dialog, and none of them is laid out beside the text.
- [x] Every action has an icon, a name for screen readers and a tooltip.
- [x] Delete says how many pieces went and offers Undo beside the box. Undo in the outline and Command or Control+Z take back deletes, edits and renames, the tree's title included, latest first and from anywhere on the page. Undo never overwrites writing that changed since. Deleted pieces can be restored after a reload.
- [x] No text the writer typed is lost when they leave an open edit by regenerating, continuing, deleting or moving to another piece.
- [x] Everything works by keyboard, by touch, and at 320, 860 and 1,400 pixels: `bun run build && bun run check:story-trees`. A 300-piece tree opens in under a second and answers every other action in under 100 ms.
- [x] Records, commands and requests are unchanged, so existing trees open as they were. Only the page and its state changed.
- [x] `DESIGN.md`, `PRODUCT.md`, `docs/rebuild/story-trees.md` and the mission's trial notes describe the new page. `bun run check` passes.

## Scope

In: everything on `/tree/<id>`, its state in `story-trees.ts`, and its browser check. Out: how trees are stored and synced, how requests are built, the sidebar's list of trees, and the mission's later items (World access, suggested directions, bringing ideas into the world).

This does not settle `worldcrafter-9tuz`. Sumeet still has to try story trees on real ideas.

## Report

A story tree now reads like a folder of files with one file open. What the audit found and what replaced it:

| Before | Now |
|---|---|
| A pannable, zoomable map took half the page and showed about six boxes | A 264 to 340px outline of one-line rows |
| The page ran every piece on the path together, repeating what the map showed | One piece at a time, with links to what it follows and what comes after |
| Regenerate opened an "Ask again for" form | One press writes another version. Pressing the request changes it |
| Edit opened a form with its own Save and Cancel | Edit or a double-click opens the text in place. Leaving it saves |
| Instructions and Next request opened between the text and the box | One dialog |
| Writing on took a prompt every time | Continue on an empty box. Enter sends |
| Text links in a row under every piece, no icons | One toolbar with icons for the open piece |
| Prune's Undo was a thin strip at the very bottom of the page, against the storage warning | A toast over the box, an Undo button and Command or Control+Z, for edits and renames too |
| Pruning went to the piece above | It goes to the next version, or the piece above when there is none |
| "Node", "prune", "branch 2 of 3", "beginning" | "Piece", "Delete", "Version 2 of 3", "Start" |
| An empty tree was a small box at the top of a blank page | A centred box with four starters |

- **Fact check.** Prune did have an undo, and pruned branches could be restored later. It was placed where nobody would see it, which is the same as not having one.
- **Given up.** A whole branch can no longer be read as one continuous text. Sumeet called that pointless beside a map, and the trial notes ask whether they miss it.
- **Continue** sends the word "Continue." as the request, because the model needs a turn to answer and the stored request must match what was sent.
- **Checks.** All 4,589 tests, the type check and lint pass. The browser check passes, and `bun run check:story-trees <folder>` saves its screenshots there. No real model was called.

### Responses

- 1-kso0.1: fixed in bdcddfa1e5468d8b918994cdaa5bd7314fafc9d2
- 1-kso0.2: fixed in d7c4c90dda8283bd227729f8fb9c3e4fe5f89536
- 1-kso0.3: fixed in fc9c7e356a80281de506ffc48a3d3ffe2e1c7750
- 1-kso0.4: fixed in 8ce2e6fa81f9617a9cd56603c9e5818dbaac3065
