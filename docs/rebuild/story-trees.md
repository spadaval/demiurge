# Story trees: storage

A story tree is a place to try ideas before any of them is canon. The writer says what they want, gets text back, and can go on from any earlier point. This page describes how trees are kept (`worldcrafter-zni2`). There is no page for them in the app yet.

The code is in `app/src/trees/`. `records.ts` owns the shape of the records and reads them. `store.ts` owns the commands that change them. Everything else in the app treats the records as opaque.

## Nothing in a tree is canon

Trees have their own collection, `treeRecords`, and never touch `storyRecords`. No code that reads the bible or the manuscript, or assembles a request, reads it. `isolation.app.test.tsx` runs the app over two copies of a world, one with trees, and compares manuscript order, word counts, the download, Drafts, continuity findings and the writing and Talk requests byte for byte.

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

`runTreeCommand` creates, renames, removes and restores a tree, adds or edits a node, and prunes or restores a branch. A refused command writes nothing.

- Edits and renames name the writing they replace (`expected`). If it has changed since, the command answers `stale_edit` with what is there now.
- Adding a node refuses a missing parent, a cycle, a removed tree and a pruned branch.
- Editing a node still works while its branch is pruned or its tree is removed. Text that is still arriving when the writer hides its node is kept.
- Repeating a command that already took effect succeeds and writes nothing. That covers a save that landed just as the connection dropped.
- An edit keeps fields it doesn't know, so a later build can add some.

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

No command dismisses an `edited_twice` copy yet. The page that shows them needs one.

## Unknown records

A record of a kind, version or shape this build can't read is returned in `unread`. It is saved, exported and synced as it is, and a command that would replace it answers `unsupported_record`. If two devices change one, the losing version is kept as a `copy` like any other.

## Files and older builds

- **World file and Git checkpoints:** version 7 when the world has any tree record, including a removed tree's. Builds from before trees refuse it. Without tree records the file has no `treeRecords` key and stays at version 3 to 6, with the same bytes as before.
- **Database:** version 10 adds the `treeRecords` store, indexed by tree. An older tab closes its connection instead of writing.
- **Sync:** a Worker or device from before trees refuses the whole message that holds a tree record. Deploy the Worker first, then reload every device.
