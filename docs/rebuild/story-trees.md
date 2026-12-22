# Story trees

A story tree is a place to try ideas before any of them is canon. The writer says what they want, gets text back, and can go on from any earlier point. This page describes how trees are kept (`worldcrafter-zni2`) and how a request is made from one (`worldcrafter-6ntl`). DESIGN.md, Story trees, describes the page.

The code is in `app/src/trees/`. `records.ts` owns the shape of the records and reads them. `store.ts` owns the commands that change them. `path.ts` finds the way around a tree, and `request.ts` turns a path into a request. In `app/src/app/`, `story-trees.ts` holds the state behind the page and runs the model, `story-tree-page.tsx` draws the parts, and `story-tree-layout.tsx` places them. Everything else in the app treats the records as opaque.

## Nothing in a tree is canon

Trees have their own collection, `treeRecords`, and never touch `storyRecords`. No code that reads the bible or the manuscript, or assembles a request, reads it. `isolation.app.test.tsx` runs the app over two copies of a world, one with trees and a node written by the model, and compares manuscript order, word counts, the download, Drafts, continuity findings and the writing and Talk requests byte for byte.

## Records

| Key | Kind | Data |
|---|---|---|
| `<tree>/tree` | `tree` | `id`, `title`, `createdAt` |
| `<tree>/node/<node>` | `node` | `id`, `parent`, `direction`, `text`, `createdAt` |
| `<tree>/removed` | `removed` | `nodes`: the nodes the tree had when it was removed |
| `<tree>/pruned/<node>` | `pruned` | `nodes`: the node and everything below it when it was pruned |
| `<tree>/copy/<hash>` | `copy` | `of`, `kind`, `data`: an edit that lost to another device's |

Every record also has `treeId`, `updatedAt` and, in its data, `version: 1`. A node with `parent: null` is a first node, and a tree may have several or none. IDs are permanent and minted by the caller (`newTreeId`).

Two choices keep devices out of each other's way:

- **One record per node.** Sync replaces whole records, so two devices adding to one tree never write the same one.
- **Removing and pruning are separate markers.** Pruning a branch on one device doesn't compete with an edit to it on another. Undoing either deletes only the marker, so the nodes keep every byte.

## Commands

`runTreeCommand` creates, renames, removes and restores a tree, adds or edits a node, prunes or restores a branch, and settles an edit made on two devices. A refused command writes nothing.

- Edits and renames name the writing they replace (`expected`). If it has changed since, the command answers `stale_edit` with what is there now.
- Adding a node refuses a missing parent, a cycle, a removed tree and a pruned branch.
- Editing a node still works while its branch is pruned or its tree is removed. Text that is still arriving when the writer hides its node is kept.
- Repeating a command that already took effect succeeds and writes nothing. That covers a save that landed just as the connection dropped.
- An edit keeps fields it doesn't know, so a later build can add some.

`settleCopy` ends an `edited_twice` problem. It names the copy, the writing now in the record (`expected`) and the one to keep (`wanted`). Keeping the current writing deletes the copy and nothing else. Keeping the other saves the losing record whole, with any fields this build doesn't know, and deletes the copy in the same write. Both are ordinary record changes, so the choice syncs. If one device keeps the current writing and another takes the losing one, both end with the losing one, because only that choice writes the record.

Restoring a branch undoes only that prune. The branch stays hidden if a node above it is pruned, and a smaller branch pruned on its own stays pruned.

## What sync can produce

`readTrees` never fails and never drops a record. It reports what one device can't make as a `TreeProblem`:

| Problem | What the tree shows |
|---|---|
| `parent_missing` | The node starts a recovered branch. It rejoins when the parent arrives. |
| `cycle` | The oldest node in the loop starts a recovered branch, the same one on every device. |
| `added_to_removed_tree`, `added_to_pruned_branch` | The node stays hidden with the rest, and is reported because whoever hid them never saw it. |
| `edited_twice` | The first device to sync wins. The other device's writing is kept in a `copy` record that syncs too, so both devices show both. |
| `tree_record_missing` | Nodes arrived before the tree's own record. The title is null, and renaming the tree makes a record. |

The page shows an `edited_twice` copy under its node, and `settleCopy` dismisses it. A copy for a node in a pruned branch isn't shown while the branch stays pruned.

## Requests

`buildTreeRequest` is given the prompt, the path and the direction, so nothing from another branch can reach it.

- **Chat:** the prompt is the system message, each direction is a user turn and each text an assistant turn. Turns of one role in a row are joined, because many chat templates refuse them. Text the writer began with, asked of nobody, goes in the first user turn after "What I have so far:".
- **Raw completion:** one document of `### Direction` and `### Text` parts, ending at an open `### Text`. It stops at the next `### Direction`.
- **Too long:** the first node and as many of the nearest as fit are kept, and a marker stands for the rest. If the first and last alone don't fit, the first keeps its beginning and the last its end. A direction is never cut. Without a context size in the profile, the path may use 16,000 characters.

The direction is saved as a node with no text before anything is sent, and text is saved every 1.5 seconds while it arrives. So a node with a direction and no text is one whose writing failed or was cut off, and the page offers to try it again.

Each node's request is kept in the `requests` collection as `tree/<tree>/<node>`, with no document. It holds no key. The prompt (`worldcrafter:<world>:tree-prompt`) and the writer's place in each tree (`worldcrafter:<world>:tree-places`) are in the browser's localStorage and don't travel with the world.

## Unknown records

A record of a kind, version or shape this build can't read is returned in `unread`. It is saved, exported and synced as it is, and a command that would replace it answers `unsupported_record`. If two devices change one, the losing version is kept as a `copy` like any other.

## Files and older builds

- **World file and Git checkpoints:** version 7 when the world has any tree record, including a removed tree's. Builds from before trees refuse it. Without tree records the file has no `treeRecords` key and stays at version 3 to 6, with the same bytes as before.
- **Database:** version 10 adds the `treeRecords` store, indexed by tree. An older tab closes its connection instead of writing.
- **Sync:** a Worker or device from before trees refuses the whole message that holds a tree record. Deploy the Worker first, then reload every device.
