# What the code allows

Read on 2026-12-23 at master `53726257`, worldcrafter-psh6 at `d643f869` (approved, not merged) and worldcrafter-cphx at `cec2af41` (being built). Both can still change. The lead checks this again when they land and keeps it current.

## The shape

```
browser                                 server (one D1 database)
IndexedDB, one per world                worlds    world, owner, name, rev
  records          <- same JSON ->      records   world, version, collection, key, json, rev
  history entries  <- bundles   ->      entries   world, rev, device, from, to, bundle
                                        linked    world, collection, key, rev, body   (worldcrafter-qzzq)
```

Names are a sketch. worldcrafter-jy7w owns the tables and the protocol.

## A sync

1. Pull everything after the revision this device last agreed with.
2. If this device has unsent entries, combine (decision 3). Apply the result here in one IndexedDB transaction with the received entries and the new agreed revision.
3. Push unsent entries, the combining entry if there is one, and the current records they touched, naming the revision they were built on.
4. If the server has moved, go back to 1. If the answer is lost, pull: finding its own entries there tells the device that the push landed. An entry is named by `device` and `seq`, so nothing lands twice.

**Two facts are stored, and they move at different times.** The *agreed revision* is the newest server revision whose changes are in this device's records. It moves in step 2, in the transaction that applies them, whether or not the push that follows lands. *Sent up to* is the last of this device's entries known to be on the server. It moves only when a push is known to have landed, which also moves the agreed revision to that push.

The agreed revision must not wait for the push. Say device A edits a paragraph, B takes that in, B's push is refused because A has edited the paragraph again, and B still compares with the state before A's first edit. Then both seem to have changed the paragraph, and B puts A's older text over A's newer one.

Editing can go on between 2 and 4. Entries made meanwhile are unsent and go next time, so what a push contains is fixed when it is built.

**Combining is an entry.** What unsent entries say is never rewritten. Replaying the server's line gives: what others did, then this device's entries as they were made, then one entry that turns that replay into the combined world and holds the conflicts. Its `before` values must match that replay. worldcrafter-tpzx owns its format.

If the push is refused, the combining entry stays in the log as an ordinary unsent entry, because its result is already in this device's records and the writer may have typed since. The next round adds another after it. This is safe because replay (`createReplay`) only sets each part to its `after` value, and the last combining entry corrects whatever the earlier entries leave wrong. A refused entry isn't deleted: its `seq` can't be used again, and an answer that was only lost would mean the server has it.

Compare parts, not joined records. Between the entries of one push the replay can hold a state no app ever wrote, such as an edited paragraph in a document the other device deleted, or an `order` naming a block that isn't there. `joinRecord` would turn a missing block into `null`, after which `splitRecord` can't tell the blocks apart.

**Agreed state.** Combining compares three states: the server's at the agreed revision, the server's now, and the local one. Sync keeps the first as its own copy of the records, written in the same transaction that moves the agreed revision. That costs the size of the current records, which is small beside the log. The records of a push are kept until its answer is known, because they become the agreed state if it landed.

Combining can't read the agreed state with `worldAt` or `recordAt`. On worldcrafter-psh6 both see only this device's own entries, and worldcrafter-m2op, which changes that, comes later.

## Seams

- **The log is one device's today.** Every key in `indexeddb-history.ts` starts with a device, and every reader (`changes`, `entries`, `log`, `worldAt`, `recordAt`) looks only at this device's entries. Storing another device's entries beside them is allowed for. Listing them together, in one order that is the same on every device, isn't. worldcrafter-m1ro and worldcrafter-0e3x build screens on these readers, so tell mission worldcrafter-cele's lead before changing them.
- **`who: "device"`.** worldcrafter-psh6 records what sync brings as made by "another device". Received entries now keep their own `who`, so that value and `recordedAs` in `sync/client.ts` go.
- **Applying to an open world.** worldcrafter-cphx adds `Workspace.writeOutside`, which saves open documents, holds them, runs a write and shows the result. Use it. Fetch from the network before holding anything, so typing pauses only for the local write. It refuses while text is generating, and sync then waits.
- **The story writer queue.** Applying runs as one command in the queue of `story/store.ts`, like an undo.
- **What the app can load.** `storyFromRecords` accepts dangling references, scenes missing from `sceneOrder` and a populated v2 container whose parent is missing. It refuses duplicate singletons, mismatched Trash records and unknown kinds. A combined world must pass it before it is written. `undo/references.ts` on worldcrafter-cphx knows what refers to what.
- **`sceneOrder` is one record** whose `data` is a list, so it is one part and not split by field. Two devices that each add a scene both change it. It needs the list rule.
- **Blocks move between lists.** Accepting AI text moves blocks from `children:<segment>` to `order`. If the other device edited one meanwhile, it must end up in exactly one place.
- **Starts.** A `start` entry has no records of its own. The whole world it starts from is in `historyStates`, by `device` and `seq`. Turning sync on has to send that too, or no other device can replay the log. The old Versions screen can also make a start in a version that already syncs (`planCheckout`), which has to travel as a difference or as a new whole state.
- **Unknown kinds.** A device on an older build can receive records it doesn't know. It must keep them unchanged. If it can't load the world, it says to reload and pushes nothing.

## Known traps

- **`default`.** See decision 5. The registry (`demiurge:world-registry`) is local and holds names. It is the natural place for the server ID and `docs/rebuild/world-registry.md` describes its rules for making a world.
- **A copied browser profile** gives two devices one ID and the same next `seq`. The server must refuse an entry whose name it holds with other contents, and a pull can meet the same clash. The device then takes a new ID for its entries from there on, and gives the unsent ones new names under it, along with what is stored by those names (changes, touches, starts). Entries on the server keep the name they have. Renaming those too would make the whole log look unsent and send it twice. This device's own earlier entries are then under its old ID, and its history must still list them.
- **Cleared storage** loses unsent changes and the device ID. The device opens the world from the server again as a new one.
- **Agent session records** have keys numbered within a session, so two devices continuing one discussion offline can write the same key. Neither may be lost. worldcrafter-psh6 already lets a discussion go on in a session of its own when the old one has moved past it.
- **Wiki migration** (`prepareWiki`, `story/wiki.ts`) writes when a world is loaded. A second device receives a world that has already migrated. Turning sync on must come after migration. This was review finding `3-wpul.1` of worldcrafter-htym, left to worldcrafter-zvj0.
- **Shared helpers in old files.** `story/store.ts` uses `MAX_KEY_LENGTH` from `sync/protocol.ts` and `hashRecord` from `sync/state.ts`. Story trees keep a losing edit as a `copy` record with a way to settle it. Sync was never on, so no such copies exist, and conflicts should be shown one way.
- **Generated text while syncing.** A streaming segment is saved repeatedly. Sending half a generation is harmless but wasteful.

## Cloudflare

Read in Cloudflare's documentation on 2026-12-23.

- D1: a row, string or blob is at most 2 MB, a query takes at most 100 bound values, and `batch()` is one transaction. There is no transaction across round trips, so "only if the revision is still N" has to be SQL inside the batch. A batch counts as one query towards the limit of 50 for each request on the free plan.
- D1 free plan: 500 MB for a database, 100,000 rows written and 5 million read a day.
- D1 returns a blob as an array of numbers, which costs CPU to convert. Workers' free plan allows 10 ms of CPU for a request, not counting time spent waiting. Text may be the better form for bundles.
- `wrangler deploy` doesn't document applying D1 migrations. They are a separate command.
- A D1 binding without a database ID makes `wrangler deploy` create one. Pushing master deploys, so such a binding would create a database in Sumeet's account.
- Removing a Durable Object class needs a delete step in `wrangler.jsonc`, which also deletes its data. `SyncWorld` should hold none, because the API refuses every request until `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set, and both are empty in the repository. `Assumption: they aren't set in the dashboard either; verified by: worldcrafter-zcsu, before the delete step is pushed.` Until then the class stays exported and bound, even once nothing uses it.
- `Assumption: bun:sqlite runs the same SQL as D1; verified by: worldcrafter-jy7w against Wrangler's local D1 if it runs here without a watch, else worldcrafter-zcsu on the real one.`

## Hot files

`app/src/storage/change-log.ts`, `indexeddb.ts`, `indexeddb-history.ts`, `memory.ts`, `memory-history.ts` and `contract.ts`, and `app/src/workspace/workspace.ts` and `document-session.ts`, are also what mission worldcrafter-cele edits. Agree with its lead who edits them when. That mission's `architecture.md` still says worldcrafter-zvj0 will read the base of a merge back from the log. Nothing in this plan asks that of the log: sync keeps its own copy ("Agreed state"). Any item that raises `DB_VERSION` follows the going-live rules in that mission's `architecture.md`.
