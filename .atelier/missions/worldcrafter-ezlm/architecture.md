# What the code allows

Read on 2026-12-23 at master `53726257`, worldcrafter-psh6 at `d643f869` and worldcrafter-cphx at `cec2af41`, before either merged. The lead checked the storage, sync and worker claims against master once worldcrafter-psh6 landed (no difference in those files), and keeps this current. The rule for combining is on master in `app/src/sync/combine/` since worldcrafter-dpeh (`c1369755`), tried on three simulated devices, and where it differs from this page the code and its tests win. worldcrafter-jy7w is on master at `b58d999c`: the protocol and tables it settled are in `docs/rebuild/sync.md`, which now wins over the sketch below.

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

1. Pull everything after the revision this device last agreed with. First look for this device's own entries in it. If they are there, an earlier push landed and its answer was lost: those entries are sent, and the agreed state becomes that push's. Only what came after it is new.
2. If this device has unsent entries, combine (decision 3) and rebase them on what arrived. Apply the result here in one IndexedDB transaction with the received entries and the new agreed revision.
3. Push the unsent entries and the current records they touched, naming the revision they were built on.
4. If the server has moved, or the answer is lost, go back to 1. An entry is named by `device` and `seq`, so nothing lands twice.

**Two facts are stored, and they move at different times.** The *agreed revision* is the newest server revision whose changes are in this device's records. It moves in step 2, in the transaction that applies them, whether or not the push that follows lands. *Sent up to* is the last of this device's entries known to be on the server. It moves only when a push is known to have landed, which also moves the agreed revision to that push.

The agreed revision must not wait for the push. Say device A edits a paragraph, B takes that in, B's push is refused because A has edited the paragraph again, and B still compares with the state before A's first edit. Then both seem to have changed the paragraph, and B puts A's older text over A's newer one.

Editing can go on between 2 and 4. Entries made meanwhile are unsent and go next time, so what a push contains is fixed when it is built.

**Combining rebases the unsent entries.** Nobody else has seen them, so they can still change. One function, `merge(agreed, server, local)`, follows decision 3 and returns a world the app can load. It also takes what this device remembers of records it kept after a deletion ("Agreed state"). It isn't exported: `rebase` in `app/src/sync/combine/` is the only way in, and `combineStored` is what reaches storage. It adds no conflicts to that world. Take the states this device went through while unsent: the agreed state, then the state after each unsent entry. Merge each of them with the server's state. The first gives the server's state itself and the last gives the combined world. Each rebased entry is the difference between two neighbouring merged states. It keeps its name, time, `who`, `why` and change ID. (After a copied profile, entries get their new names first and are rebased then.)

- Every state in the history is one the app can load, and each `before` is what really stood there. Undoing the later of two clashing edits brings back the other device's text. Left as they were written, the entries would bring back text from before both edits, and an edit to a document deleted elsewhere would replay as a document with one paragraph.
- A refused push leaves no extra entry that corrects another. The next round rebases the same entries again, from the state they now stand on.
- An undone edit stays undone without touching the other device's change, because the merge compares whole states and not single entries.
- Entries on records nobody else changed come out as they were, so the work is small. An entry left with no difference stays, empty, so that its name isn't missing.
- Only entries that step 1 didn't find on the server are rebased, and only when the server has moved. A push built on the old revision can then no longer land, so an entry can't be on the server in one form and here in another.
- An entry is permanent once it is on the server. `docs/rebuild/history.md` says so. The rows found by an entry's subjects are written again with it.

**A conflict is a record.** It lives in a logged collection and travels like any other record, so a new device has it with the first download, a dismissal reaches every device, and nothing has to search the log for it. The combining device compares only the last merge for conflicts, and writes them in one entry of its own after the rebased ones.

Each part has at most one open conflict, which lists the other texts. For each part, the text in place and the listed texts are one set, and the two devices' sets are merged three ways against the agreed set (`combineTexts` in `app/src/sync/combine/conflicts.ts`, decision 12). A text leaves the list only when a device that had it in view replaced it. So when a push is refused and the other device has edited the paragraph again, the conflict offers its newest text only, and a text a third device wrote over without having seen it stays listed. When what arrived was about something else, the conflict stays as it was. It must not be dropped and worked out again on a retry: by then the agreed state holds the other text, and the comparison no longer finds the clash.

**Agreed state.** Combining compares three states: the server's at the agreed revision, the server's now, and the local one. Sync keeps the first as its own copy of the records, written in the same transaction that moves the agreed revision. That costs the size of the current records, which is small beside the log. The records of a push need not be kept until its answer is known: if it landed, the agreed state is worked out from the entries sent.

Three states are not enough once a deletion is outlived (decision 12). When this device keeps a record another device deleted, the agreed state no longer holds it. So the device also keeps, for each such record, the last text it had in common with the server (`outlived`), written in the same transaction. Without it, a paragraph this device never touched goes on top of another device's edit of it, and that edit is only listed. The same holds for one alternative of a passage that another device deleted and this device kept only because it was the one in use, so `outlived` can have entries for records the server still holds. An entry goes when this device no longer has the record or alternative, or the agreed state has it again (`stillHeld` in `app/src/sync/combine/merge.ts`).

A deletion says nothing about the texts in the record (decision 14). So combining also needs what each side said last of a record it has deleted, and the last text in common becomes what the server said last. It also needs what each side did to the listed texts on the way: which it put in place and which it dismissed, and whether the record was gone by then (decision 15). The records at the end don't show that, because a text that was taken may have been written over since. That is why `rebase` takes the entries that arrived, in order, and not only the server's records at the end. A pull that sent records without their entries would not do.

While this device's entries are combined one by one, a record it has deleted in the end keeps the other device's texts in place at every step. Otherwise undoing the deletion would put this device's old text over the other's.

Combining can't read the agreed state with `worldAt` or `recordAt`. On worldcrafter-psh6 both see only this device's own entries, and worldcrafter-m2op, which changes that, comes later.

## Seams

- **The log is one device's today.** Every key in `indexeddb-history.ts` starts with a device, and every reader (`changes`, `entries`, `log`, `worldAt`, `recordAt`) looks only at this device's entries. Storing another device's entries beside them is allowed for. Listing them together, in one order that is the same on every device, isn't. worldcrafter-m1ro and worldcrafter-0e3x build screens on these readers, so tell mission worldcrafter-cele's lead before changing them.
- **`who: "device"`.** worldcrafter-psh6 records what sync brings as made by "another device". Received entries now keep their own `who`, so that value and `recordedAs` in `sync/client.ts` go.
- **Applying to an open world.** worldcrafter-cphx adds `Workspace.writeOutside`, which saves open documents, holds them, runs a write and shows the result. Use it. Fetch from the network before holding anything, so typing pauses only for the local write. It refuses while text is generating, and sync then waits. It covers open documents only. `app/undo.ts` on that branch shows the rest: hold `bible.edits`, check unsaved titles, articles and scene plans and a story tree that is generating, and refresh documents, manuscript, talk, Trash and trees afterwards. Share that code with undo.
- **The writer queues.** Applying holds every queue an undo holds, not the story queue alone: trees, outlines, timelines, World entries and story (`app/undo.ts`, on master since worldcrafter-cphx). Found when worldcrafter-jy7w was merged with undo: a sync that lands between an undo's read and its write loses the received text from the document, on memory, IndexedDB and an upgraded world. The text stays in the log. Nothing in the app syncs yet, and worldcrafter-avfl must close this before it does.
- **What the app can load.** `storyFromRecords` accepts dangling references, scenes missing from `sceneOrder` and a populated v2 container whose parent is missing. It refuses duplicate singletons, mismatched Trash records and unknown kinds. A combined world must pass it before it is written. `undo/references.ts` on worldcrafter-cphx knows what refers to what.
- **`sceneOrder` is one record** whose `data` is a list, so it is one part and not split by field. Two devices that each add a scene both change it. It needs the list rule.
- **Blocks move between lists.** Accepting AI text moves blocks from `children:<segment>` to `order`. If the other device edited one meanwhile, it must end up in exactly one place.
- **Starts.** A `start` entry has no records of its own. The whole world it starts from is in `historyStates`, by `device` and `seq`. Turning sync on has to send that too, or no other device can replay the log. The old Versions screen can also make a start in a version that already syncs (`planCheckout`), which worldcrafter-9xrl settles. In a world that syncs, a file or an earlier state put into the current version is recorded as its differences (`planCheckout` does this for a restore) and never as a new `start`. It is then rebased like any other change: what another device wrote meanwhile stays, or is listed.
- **Messages of a discussion** are keyed by number (`<topic>/message/000003`) and the topic counts them, so two devices that both reply write the same key. They are a list, not a clash (decision 3).
- **Who owns a world.** `worker/access.ts` accepts a token with neither email nor `sub` as the subject `""`. All such tokens would share their worlds.
- **Unknown kinds.** A device on an older build can receive records it doesn't know. It must keep them unchanged. If it can't load the world, it says to reload and pushes nothing.

## Known traps

- **`default`.** See decision 5. The registry (`demiurge:world-registry`) is local and holds names. It is the natural place for the server ID and `docs/rebuild/world-registry.md` describes its rules for making a world.
- **A copied browser profile** gives two devices one ID and the same next `seq`. The clash shows on a pull, because a push is only taken from a device that has pulled everything: the pull brings an entry with this device's ID and a `seq` it has used for something else. The server never opens a bundle, so it can't compare entries. It keeps the last `seq` it holds for each device in each world and refuses a push that doesn't go on from there. On such a pull the device takes a new ID for its entries from there on, and gives the unsent ones new names under it, along with what is stored by those names (changes, touches, starts). Entries on the server keep the name they have. Renaming those too would make the whole log look unsent and send it twice. This device's own earlier entries are then under its old ID, and its history must still list them.
- **Cleared storage** loses unsent changes and the device ID. The device opens the world from the server again as a new one.
- **Agent session records** have keys numbered within a session, so two devices continuing one discussion offline would write the same key. Decision 10 avoids it. `rejoin` in `talk/talk.ts` on worldcrafter-psh6 is a start, but it only acts when the old session is here and has moved past the topic. Without the session, replying fails with `no_session`.
- **Wiki migration** (`prepareWiki`, `story/wiki.ts`) writes when a world is loaded. A second device receives a world that has already migrated. Turning sync on must come after migration. This was review finding `3-wpul.1` of worldcrafter-htym, left to worldcrafter-zvj0.
- **Shared helpers in old files.** `story/store.ts` uses `MAX_KEY_LENGTH` from `sync/protocol.ts` and `hashRecord` from `sync/state.ts`. Story trees kept a losing edit as a `copy` record until worldcrafter-tpzx removed them. Conflicts are listed one way.
- **Generated text while syncing.** A streaming segment is saved repeatedly. Sending half a generation is harmless but wasteful.

## Cloudflare

Read in Cloudflare's documentation on 2026-12-23.

- D1: a row, string or blob is at most 2 MB, a query takes at most 100 bound values, and `batch()` is one transaction. There is no transaction across round trips, so "only if the revision is still N" has to be SQL inside the batch. A batch counts as one query towards the limit of 50 for each request on the free plan.
- D1 free plan: 500 MB for a database, 100,000 rows written and 5 million read a day.
- D1 returns a blob as an array of numbers, which costs CPU to convert. Workers' free plan allows 10 ms of CPU for a request, not counting time spent waiting. Text may be the better form for bundles.
- `wrangler deploy` doesn't document applying D1 migrations. They are a separate command.
- A D1 binding without a database ID makes `wrangler deploy` create one. Pushing master deploys, so such a binding would create a database in Sumeet's account.
- `app/wrangler.jsonc` describes two Workers. `env.ink` (`demiurge`) serves https://demiurge.spadaval.com, and the root one (`worldcrafter`) is the old site. Only `env.ink` gets the database. `SyncWorld` is in both.
- Removing a Durable Object class needs a delete step in `wrangler.jsonc`, which also deletes its data. `SyncWorld` should hold none, because the API refuses every request until `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set, and both are empty in the repository. `Assumption: they aren't set in the dashboard either; verified by: worldcrafter-zcsu, before the delete step is pushed.` Until then the class stays exported and bound, even once nothing uses it.
- `Assumption: bun:sqlite runs the same SQL as D1; verified by: worldcrafter-jy7w against Wrangler's local D1 if it runs here without a watch, else worldcrafter-zcsu on the real one.`

## Hot files

`app/src/storage/change-log.ts`, `indexeddb.ts`, `indexeddb-history.ts`, `memory.ts`, `memory-history.ts` and `contract.ts`, and `app/src/workspace/workspace.ts` and `document-session.ts`, are also what mission worldcrafter-cele edits. Agree with its lead who edits them when. That mission's `architecture.md` still says worldcrafter-zvj0 will read the base of a merge back from the log. Nothing in this plan asks that of the log: sync keeps its own copy ("Agreed state"). Any item that raises `DB_VERSION` follows the going-live rules in that mission's `architecture.md`.
