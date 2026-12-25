# The worldline model

How Demiurge represents the worldlines of a world, what is wrong with that today, and the model proposed to replace it. [History and worldlines](../rebuild/history.md) and [Sync between devices](../rebuild/sync.md) describe the app as built. This page is about where the model should go next.

**Status:** decided on 2026-12-25, as mission worldcrafter-mtnr. Its `decisions.md` has what was chosen. Two choices there go beyond this page as first written, and both are marked below: Prime is a name that moves, and a merged worldline lives on. Code references are to master `9d3401b2`. The code calls a worldline a version and stores Prime under the name "Main"; the page has used the words on screen since they changed on 2026-12-25 (`worldcrafter-bdt3`). Nothing here is built yet.

## Summary

A worldline is a branch of a world's change log: a stored copy of the world at the fork, followed by the worldline's own entries. Demiurge already stores worldlines this way. It does not yet merge them.

The model has five parts.

1. **Worldlines merge.** Bringing one worldline's changes into another combines three states by the rule sync already uses: what the two last had in common, and what each says now.
2. **Prime is a name on one worldline.** "Use this worldline as Prime" moves the name and writes nothing. Today it overwrites Prime.
3. **The copy made at a fork is the first merge base.** It stays, and it syncs as it already does.
4. **A worldline drops `base`,** a number that only one device can read.
5. **Each push carries a fingerprint of the records it leaves,** so a device can tell that it has drifted from the server.

Everything else stays: the change log, undo, the server's numbering of pushes, the rebase of unsent entries, and conflicts as records.

This is a hybrid of the two classic models. Within a worldline, history is a log of named changes. Between worldlines, a branch point is a stored state and a merge compares states. [Figma's Branching](#document-apps-with-a-central-server) has the same shape.

## Two ways to model worldlines

Version control systems divide on what they store and what they work out.

| | Version-based (Git, Fossil, Jujutsu) | Change-based (Pijul, Darcs) | Demiurge today |
|---|---|---|---|
| What has identity | A state. A commit is a snapshot plus its parents | A change. A state is a set of changes | A change (its change ID) and each entry (`device`, `seq`). A state is "worldline V after entry E" |
| A change is | Worked out by comparing two states | Stored, immutable, with its dependencies | Stored, with before and after for each part, and rewritten until it is sent |
| A state is | Stored | Worked out by applying a set of changes | Worked out by replaying entries in order from a stored start |
| A branch is | A pointer to a commit | A set of changes | A full copy at the fork, then its own entries |
| Merge | Three-way, from a base found in the ancestry | Union of the two sets | None for worldlines. Three-way for sync |
| The same change in two branches | Two unrelated commits | One change, present in both | Not possible. An entry has one worldline |
| Undo of an old change | A new commit that reverses it | Remove it if nothing depends on it, or record its inverse | A new change that puts back each part that still says what the change left |
| A conflict | A failure to resolve before committing (Git), or stored in the commit (Jujutsu) | A state like any other | A record, listed until settled |
| Order | Partial: the ancestry graph | None needed between independent changes | Total: the server's revisions |

**Demiurge belongs to a third family:** a log of operations that a server puts in order, with each client rebasing its unsent work. Google Docs, Figma and Replicache are in it ([Prior art](#prior-art)). It shares one trait with each classic model.

- Like a change-based system, a change has a name, an author and a reason, and can be undone alone. That works without a theory of patches because every paragraph, field and beat has a permanent ID, so changes to different parts never interfere. Pijul gets the same property by giving every line an identity.
- Like a version-based system, combining compares three states (`agreed`, `server` and `local` in `app/src/sync/combine/merge.ts`).

It is not change-based where it counts. Entries mean something only when replayed in order: `createReplay.apply` in `change-log.ts` sets each part to its `after` and never reads `before`. Mission worldcrafter-ezlm chose this on purpose. Decision 2 turned down a design where every device works out the same world from the same entries, "because every build would then need identical rules for ever".

## How worldlines work today

### What a worldline is

- **A details row,** `["details", id]` in `historyMeta`: `id`, `name`, `archived`, `note`, `base`, `createdAt`, `updatedAt`, and `was` for a worldline that was renamed to Prime (`app/src/storage/versions.ts`).
- **A `start` entry** with `reason: "version"` and `from: <source version>`. The whole world at that moment is stored with it, record by record, in `historyStates` under `[device, seq, collection, key]` (`createVersion` in `indexeddb-versions.ts`).
- **Every later entry** whose `version` field is its ID.
- **A parked copy,** if the worldline has been open before and is not open now: a second full copy under `["parked", version, …]`. Only the open worldline's records are in the world's own stores.

Conversations belong to a worldline. Stored requests and agent sessions belong to the whole world.

### Forking

A fork is a full copy. `createVersion` reads the source's state, as it is now or replayed to a `seq`, and stores all of it. [History](../rebuild/history.md) measures about 4 MB for each start at the end of a simulated year of heavy writing.

The start entry names the source worldline and not the entry it forked at. `base` records that, but only against Prime: a worldline made from another worldline inherits that worldline's `base`, and where it left its real parent is recorded nowhere.

A worldline's history begins at its fork. Changes are indexed by `[device, version, change]`, and `worldAt` answers null for a worldline before its start. Text from before the fork has no change in that worldline, so `undo/agent-marks.ts` and the History page search every worldline's changes to find who wrote it.

### Prime

Prime is special in these places.

- Its ID is `main` in every world, and it is the open worldline when none is recorded.
- `editVersion` refuses to rename or archive it. Its `base` is null.
- Every other worldline's `base` counts Prime's changes. No worldline is related to any worldline but Prime.
- Sync runs only while Prime is open (`onMain` in `app/src/sync/client.ts`), and the first upload and download name it.
- Shared model settings are written only on Prime (`generate/shared-settings.ts`).
- `makeMain` requires Prime to be open, and writes to it.
- A backup without Prime is refused (`history-file.ts`), and the in-memory demo has only Prime.
- Upgrade step 13 renames the open worldline to `main` in a world whose Prime the log never met.
- Other worldlines keep their open tabs under a key of their own (`draftTabs` in `app/history-session.ts`).
- It is listed first, and the Worldlines dialog hides the worldline actions for it.
- `scripts/sync-server` checks only Prime's records. The first upload's `finish` step counts `records` rows across all worldlines (`worker/worlds.ts`).

### Switching, restoring and using a worldline as Prime

**Switching** (`openVersion`) checks that nothing was written since the dialog opened, parks the live records, installs the target's from its parked copy or a replay, and adds a `checkout` entry. It runs on a fresh page under the writer lock.

**Restoring a moment** (`restoreWorld` in `app/src/undo/world.ts`) reads the moment with `worldAt`, plans every record from now to then, and writes the differences as one change, `world/<id>`.

**Using a worldline as Prime** (`makeMain`) does the same with the worldline's current state as the target.

- Every undoable record of Prime becomes the worldline's. Nothing is merged.
- Conflict records, conversations and agent records are not undoable (`undoable` in `undo/plan.ts`) and are left alone. Conversations are the one thing combined: `gainedTalk` adds those Prime lacks and copies one that went on in both.
- The dialog first says how often Prime has changed since `base`. `mainChangesSince` reads only this device's index, so on a synced world it leaves out what another device wrote to Prime.
- `countFromHere` then moves the worldline's `base` to Prime's last entry, and the worldline lives on.
- Undo takes the change back part by part and keeps later work.

### Names and order

- An entry is `(device, seq)`, ascending for each device.
- Until an entry is sent, a rebase can rewrite what it says, and a copied browser profile can move it to a new device ID (`renameDevice` in `indexeddb-sync.ts`). A `NamedMoment` therefore finds its entry by change ID and `seq`, without the device.
- A change ID is 128 random bits shared by the change's entries, or is derived from the change it undoes.
- Across devices, the order is that of the server's revisions. Clocks order nothing.

### Worldlines and sync

Sync refuses to run on any worldline but Prime. More of a worldline travels than that suggests.

| Already travels | Does not |
|---|---|
| Every worldline's entries. `nextEntries` does not filter by worldline | A worldline's name, archive state and `base` |
| The full state stored with each `start` entry, which `storage.sync.details` attaches | Current `records` rows on the server for any worldline but Prime |
| `checkout` entries | Agreed records on a device for any worldline but Prime |

Other devices store what arrives. Combining leaves the entries of other worldlines alone: `asDifferences` in `combine/stored.ts` filters by worldline.

### Checking a device against the server

Nothing does. The pushing device sends the records it worked out, and every other device works out its own by replaying entries (`advance`). `checkRecords` checks only that each record is well formed. `bun scripts/sync-server.ts check` compares the server's log with the server's records, by hand, from an export.

## What is wrong

**Using a worldline as Prime undoes Prime's later work.** A typo fixed in chapter 1 of Prime after the fork is put back when the worldline with the new ending is used as Prime. The dialog warns with a count, and on a synced world the count leaves out other devices. Once worldlines sync, a worldline and Prime will be edited on different devices as a matter of course, and this case stops being rare.

**`base` cannot sync.** It is a `seq` in one device's log.

**Two devices can drift apart unnoticed.** A fault in replay or combining on one build would leave a phone and a laptop holding different worlds, with no error. That is one of the two faults the prototype bar says must block sync.

**The model is a branching model that isn't called one.** It has a fork point (`base`), a source (`from`), a line of entries for each branch, a parked working copy and a warning about how far Prime has moved. The merge is the part left out.

## What the model must do

| Need | Standing | Source |
|---|---|---|
| Undo any one change later and keep newer work | Firm, shipped | Mission worldcrafter-cele, outcome and criterion 2 |
| See who made each change and why | Firm, shipped | Same, decision 3 |
| The world as it was at any moment | Firm, shipped | Same, decision 6 |
| Worldlines beside each other: name a moment, start a worldline, switch, compare, archive | Firm, shipped | Same, decision 6 |
| An agent that acts with no approval step | Firm | Same, decision 2 |
| Two devices that wrote apart end the same, with clashes listed | Firm, shipped for Prime | Mission worldcrafter-ezlm, criterion 1 |
| One history across devices, and undo of another device's change | Firm, being built | worldcrafter-giw1, worldcrafter-m2op |
| Every worldline on every device | Planned, not started | worldcrafter-9xrl |
| The server's records readable as plain JSON, for MCP and publishing | Firm, as a constraint | Mission worldcrafter-ezlm, decisions 1 and 7 |
| Merging two worldlines | Not asked for. Out of scope in mission worldcrafter-cele | See "What is wrong" for why it matters anyway |
| Carrying one change from a worldline into Prime without the rest | Not asked for | |
| A device checking that it matches the server | Not asked for | |
| Several people writing in one world | Out of scope in both missions | |

**Branching manuscripts (worldcrafter-okm8) are not a worldline need.** Their routes are all canon at once, in one world, and a reader chooses between them. That is a graph of scenes inside one state of the world, like a story tree. A worldline is another state of the whole world, of which one is Prime. Routes modelled as worldlines could never be read side by side as one story.

## Options

| Need | Version-based | Change-based | Today | Chosen |
|---|---|---|---|---|
| Undo one old change | Weak. A change has no identity and is rebuilt by comparing states. Demiurge left Git for this | Strong | Met | Met, unchanged |
| Who and why | For a commit only | For each change | Met | Met |
| The world at any moment | Natural | Awkward. With no order, a moment needs a recorded tag | Met | Met |
| Worldlines beside each other | Natural | Natural | Met, with a full copy at each fork | Met, with the same copy |
| Devices end the same | A merge or a rebase on every sync | Natural, but every build must apply changes identically for ever | Met | Met, unchanged |
| No approval step | Neutral | Neutral | Met | Met |
| Use a worldline as Prime and keep Prime's later work | Three-way merge | Union | Not met | Met by the combine rule |
| A worldline's history shows where its text came from | Follow the parents | The change is in both | Not met. Readers search every worldline | Not met. See [Later](#later) |
| Every worldline syncs | Natural | Natural | Not built | Small. The entries and fork copies already travel |
| Cost from today | Store snapshots, then rebuild undo and provenance on top. This reverses mission worldcrafter-cele | Make every entry immutable and independent of order, stop rewriting unsent entries, and redo replay, undo, combining and "the world at a moment" | None | One merge function over three states, and one fingerprint |

**Why not version-based throughout.** Demiurge was version-based until mission worldcrafter-cele: Git checkpointed the whole world about once a minute. Undoing one thing the agent did threw away everything written since, and a change had no author or reason of its own.

**Why not change-based throughout.** The attraction is real: a change the agent made in a worldline would arrive in Prime as itself, with its request and its own Undo. Three things stand in the way.

- An unsent entry is rewritten when it is rebased, so it has no fixed content to be named by.
- A set of changes has no "moment". History, named moments and restores are all built on one. Pijul and Darcs both added tags or snapshots to get it back.
- Every build would have to apply the same changes to the same result for ever, across blocks, block order, fields, beats, alternatives and discussion messages, and leave a story the app can load. Decision 2 of mission worldcrafter-ezlm declined that cost.

## The design

### A fork

Unchanged. A fork stores the whole world at that moment with its `start` entry. That stored state is the worldline's **base**: what Prime and the worldline last had in common.

### Prime as a name

Prime is a name that one worldline carries. Making a worldline Prime moves the name. Nothing is written to the world, what was Prime stays as a worldline, and moving the name back undoes it. The name is one value for the whole world, and if two devices move it while apart, the one that syncs second wins.

About ten places read the ID `main` to mean Prime today ([Prime](#prime)). Most read the name instead. Stored keys and old upgrade steps keep the ID, and the model settings must not follow the name: each worldline holds its own old copy of them, API keys included.

A device stays on the worldline it has open when Prime moves, and says so.

Edits made to the old Prime after a worldline was started stay on the old Prime. To have them too, the writer merges.

### Merging

A worldline merges with the worldline it was started from, in either direction. It is a three-way merge of the base **S**, the worldline changed **M**, and the worldline brought in **V**, by the rule in `app/src/sync/combine/`:

```
server  = remember(worldOf(S), [one entry: changesBetween(S, M)])
entries = [one entry: changesBetween(S, V)]
result  = rebase(worldOf(S), server, entries)
```

`result.world` is what M becomes, and `result.conflicts` is what to list. The worldline takes the place sync gives the combining device, so its text wins a clash.

| Since the fork | Result |
|---|---|
| Prime changed one part and the worldline another | Both stay, nothing listed |
| Both changed the same part | The worldline's text in place, Prime's listed |
| One side deleted what the other left alone | Gone, nothing listed |
| One side deleted what the other edited | It stays with the edit, and the deletion is listed |
| Both added paragraphs to one document, or scenes to the scene order | All are there |
| M did not change | M says what V says |

Around the merge:

- **One change, one Undo,** written by the path `makeMain` uses today for its overwrite.
- **A merge changes the open worldline.** Storage writes only there.
- **Conflict records need a write of their own,** since that path leaves them alone. Undoing the merge leaves them listed until they are dismissed, as [sync](../rebuild/sync.md) says of any undo.
- **Conversations and agent records are taken out first.** Conversations keep `gainedTalk`, and model settings are not merged at all.
- **The result is checked with `combinedProblem`** before it is written. `rebase` does not check that a world loads.
- **The two entries have fixed, made-up IDs.** A listed text is known by its words and the change it came from (`listedKey` in `combine/conflicts.ts`), so a new ID at each merge would list the same text twice. Every listed text then names the merge as its source, and not the change that wrote it. Naming the real change is a lookup in the log that can be added later.

### Merging a worldline twice

A second merge from the same base is wrong. The worldline's older text replaces a newer edit of Prime's, and a paragraph Prime deleted since comes back unlisted.

There are two ways to prevent it. The second is chosen, because with Prime a name that moves, a worldline is merged by a writer who means to go on with both.

1. **Merging a worldline archives it.** To carry on, the writer starts a new worldline. Figma's Branching does this.
2. **Each merge stores the worldline's state as the next base.** A base stops counting when its merge is undone, in whole or in part, or the changed worldline is restored to a moment before it, and the base before it applies again. A worldline then lives on after it is merged, as it does today, at the cost of one more copy of the world for each merge. Merging the other way is the same function with the sides swapped, and moves the base in the same way.

### `base`

Removed from `WorldVersion`. The merge reads the stored state, and the dialog no longer counts.

### Syncing worldlines (worldcrafter-9xrl)

- **What is new:** a worldline's name and archive state, `records` rows on the server for each worldline, and agreed records on each device for each worldline.
- **The name** can be carried by the fork entry. Renaming and archiving are small entries, or one small record for the world merged by `updatedAt`, which `WorldVersion.updatedAt` allows for.
- **Combining** needs no new rule. It already works one worldline at a time.
- **A merge** is an ordinary change to one worldline, and a device with unsent changes to that worldline rebases them over it like any other. Its base has to travel too. **Making a worldline Prime** is one value that syncs.
- **`checkout` entries** say which worldline a device has open. They travel, and a device that receives one must not act on it.
- **`finish` and `sync-server check`** become per worldline.

### A fingerprint on each push

Each push carries two fingerprints of the worldline's agreed records: as the push found them, and as it leaves them. The server refuses a push whose first doesn't match what it holds, and stores the second beside the revision. A device that has applied a pull works out its own and compares. If they differ, sync stops for that world and says so.

It catches a replay or a combination that comes out different on one device. It does not catch storage changed behind the app's back, which would take hashing the whole world at every sync.

- `hashRecord` in `app/src/storage/canonical.ts` is a SHA-256 of a record's canonical JSON. `stateDigest` in `change-log.ts` fingerprints a whole state with two 32-bit FNV passes, enough to notice drift.
- A running sum of the record hashes avoids hashing the whole world at each sync: take out a record's old hash and add its new one. Darcs names a state this way, by the XOR of its patch hashes.
- It must leave out what a device keeps only for itself (`lost` in the agreed records).

### What stays

- The log: one entry for each storage transaction, parts with before and after, change IDs, who and why.
- The server numbering pushes, and the second device rebasing its unsent entries.
- `undoChange`, and its rule that a part goes back only if it still says what the change left.
- Conflicts as records, and deleted records that keep what they last said.
- The full copy at a fork.
- The ID `main` of the first worldline, and the rule that a worldline merges only with the worldline it came from.
- Requests and agent sessions belonging to the whole world.

### Later

The second is the mission's last step. The first is not planned.

- **Where a worldline came from.** The fork entry could name its source moment as a named moment does, by worldline, change ID and `seq`. History could then go on from a worldline's first entry into its parent, and the search across worldlines in `agent-marks.ts` could go.
- **One change brought into another worldline.** It is a merge of three states: the source before the change, after it, and the target now. In the target it is a new change with its own ID, the same author and request, and a link to the change it came from. It can't keep the change ID, because undo's reports and dismissed marks are kept for the whole world under it.

## Why a fork cannot be a pointer

A fork that named its parent entry, and copied nothing, would save 4 MB a worldline. It fails on a world that syncs.

- **Entries move.** An unsent entry is rewritten when it is rebased. If a worldline forks from Prime at an unsent entry, replaying Prime to that entry later gives a state the worldline never started from.
- **Replay reads one device.** `replayTo` reads this device's entries only, so "Prime at entry E" leaves out other devices' work. worldcrafter-giw1 changes that, and not the point above.
- **The server keeps no past.** Its `records` rows are the newest state.

The same holds for a base that is a position in a log, which is what `base` is today. A branch point has to be a stored state.

## Content hashes

A content hash can do five jobs. Demiurge needs it for one.

| Job | Needed? |
|---|---|
| Name a state when no authority numbers them, which is why Git has them | No. The world, the worldline and the server's revision name a state |
| Tell that a push landed, or landed twice | No. An entry is named by `device` and `seq`, and the server refuses a push that doesn't follow the last |
| Store unchanged content once across branches | Not yet. Storing each record under its hash would let a fork share what didn't change, at the cost of a second storage layout, to save 4 MB a worldline |
| Show tampering | No. There is one writer and one server |
| Notice that two copies have drifted apart | Yes. This is the fingerprint above |

Removing Git lost none of this. Git's hashes named checkpoints inside one browser, and sync was never on while Git was there, so they never compared two devices. `hashRecord` and `stateDigest` are both still in use.

## What has been tried

The merge was run on small hand-made worlds, in a script outside the repository, with the construction under [Merging](#merging). Every row of that table came out as shown, except the last, which follows from the rule and was not run. Two more cases were run:

- Merge, undo, merge again from the same base: the same result as the first time, and the conflict record is not duplicated.
- A second merge from the same base without an undo: wrong, as [Merging a worldline twice](#merging-a-worldline-twice) says. With the worldline's state at the first merge as the base, it came out right with nothing listed.

One difference gave the same result as separate entries in the two cases compared: a part edited twice, and a part edited and then put back.

Not tried:

- Discussions, passages and AI segments.
- `combinedProblem` on a merged world.
- A world of real size.
- Two states that have drifted for weeks. Sync's trials cover minutes. How scene order comes out after a large restructure, and how many conflicts are listed, are the main unknowns. They need a trial on a real world.
- Prime as a name. Nothing of it was tried.
- The fingerprint. None of it is built.

No test in the repository covers any of this yet.

## What was decided

1. **Does "Use this worldline as Prime" merge, or replace?** Neither. It moves a name, and merging is a separate action.
2. **Does a worldline end when it is merged?** No. Each merge stores the next base.
3. **Can one change be brought across by itself?** Yes, as the last step ([Later](#later)).

## Decisions this builds on

- Mission worldcrafter-cele, decision 2: undo afterwards, no approval step.
- Mission worldcrafter-cele, decision 6: worldlines stay, on the log. "Propose to Prime" went, and **Use this worldline as Prime** replaced it.
- Mission worldcrafter-ezlm, decision 2: the server numbers pushes, and the device that syncs second combines.
- Mission worldcrafter-ezlm, decisions 3 and 16: the combine rule, and deleted things that keep what they last said.

## Prior art

Each system below is described from its own documentation, linked beside each statement. Where a source says nothing on a point, the entry says so.

### Version-based

**Git.**
- Stores commits, trees and blobs, immutable. It "does not store the diff for a commit"; the diff is calculated from the parent ([data model](https://git-scm.com/docs/gitdatamodel)). Deltas in packfiles are a storage optimisation ([packfiles](https://git-scm.com/book/en/v2/Git-Internals-Packfiles)).
- A state is named by the hash of the commit, which covers its tree, its parents and its metadata. A change has no stored name. The nearest thing is a computed [patch ID](https://git-scm.com/docs/git-patch-id), used "to look for likely duplicate commits".
- A branch is a [movable pointer](https://git-scm.com/book/en/v2/Git-Branching-Branches-in-a-Nutshell). A merge "considers exactly three points": two heads and the merge base ([FAQ](https://git-scm.com/docs/gitfaq)), and the merge commit records both parents.
- Cherry-pick [records a new commit](https://git-scm.com/docs/git-cherry-pick) with no link to the original beyond an optional line of text.
- Undo of an old change is [`git revert`](https://git-scm.com/docs/git-revert): a new commit that reverses it. Reverting a merge "undoes the data" but not the history, so merging that branch again leaves the reverted work out ([how-to](https://github.com/git/git/blob/master/Documentation/howto/revert-a-faulty-merge.adoc)).
- A conflict lives in the index and as markers in files ([git-merge](https://git-scm.com/docs/git-merge)), and a tree cannot be written until it is resolved ([git-write-tree](https://git-scm.com/docs/git-write-tree)).
- A deletion is a path absent from the next tree. Renames are guessed by similarity ([diffcore](https://git-scm.com/docs/gitdiffcore)).
- Costs: the result of a merge depends on the shape of history. If both sides make a change and one reverts it, the merge still includes it ([FAQ](https://git-scm.com/docs/gitfaq)). A squash merge leaves the base where it was, so conflicts "may need to be re-resolved". A copied commit can be applied twice ([rebasing](https://git-scm.com/book/en/v2/Git-Branching-Rebasing)).
- Hashes buy integrity checking of a commit "and all objects it references" ([hash transition](https://git-scm.com/docs/hash-function-transition)) and storing an unchanged file once.

**Jujutsu.** The closest version-based system to "changes with identity".
- Stores snapshots, on Git's object store ([glossary](https://docs.jj-vcs.dev/latest/glossary/)).
- Every commit carries a random change ID that "generally remains the same" when the commit is rewritten. But "changes themselves don't exist as an object in the data model; only the change ID does."
- Two visible commits with one change ID are a [divergent change](https://docs.jj-vcs.dev/latest/guides/divergence/), which "isn't an error".
- The cherry-pick equivalent, `jj duplicate`, makes new changes with new IDs ([CLI reference](https://docs.jj-vcs.dev/latest/cli-reference/)).
- A conflict is stored in the commit as an odd-length list of trees, so a conflicted commit can be rebased and resolved later ([conflicts](https://docs.jj-vcs.dev/latest/technical/conflicts/)).
- The [operation log](https://docs.jj-vcs.dev/latest/technical/concurrency/) records every action on the repository, and two concurrent operations are merged three ways. `jj undo` walks it back. This is the same split Demiurge has between undoing a change to content and restoring the world to a moment.
- Lesson for Demiurge: a stable ID on a change, kept across rewrites, is enough to track it. Demiurge's change ID already survives a rebase in the same way.

**Fossil.**
- Stores an "unordered set of immutable artifacts" named by hash, with the tables a cache that can be rebuilt ([overview](https://fossil-scm.org/home/doc/trunk/www/tech_overview.wiki)).
- The manifest of a check-in lists its parents in the P card and, in the Q card, check-ins "cherry-picked for inclusion in or exclusion from" it ([file format](https://fossil-scm.org/home/doc/trunk/www/fileformat.wiki)). So a cherry-pick and a backout are recorded, which Git does not do.
- It has no rebase on purpose: a rebase is "a merge that forgets where it came from" ([rebase considered harmful](https://fossil-scm.org/home/doc/trunk/www/rebaseharm.md)).
- Lesson for Demiurge: recording where a merge or a copied change came from is one field. Demiurge's fork entry names its source worldline but not the moment, and "Use as Prime" records nothing about what it took.

### Change-based

**Pijul.**
- Stores a graph of lines. A change either adds vertices or relabels edges, and each edge records the change that introduced it and whether it is alive or deleted ([theory](https://pijul.org/manual/theory)).
- A change is named by a hash of its contents, dependencies and metadata. A state must be named "independent from the order", so it is computed by folding each change's hash into one value ([theory](https://pijul.org/manual/theory)).
- A channel is "a pointer to a set of changes" ([channels](https://pijul.org/manual/workflows/channels)). The implementation also keeps a numbered log with the state after each entry.
- "For any two changes A and B, either A and B can be applied in any order, or A depends on B, or B depends on A" ([why Pijul](https://pijul.org/manual/why_pijul)). Dependencies are recorded in the change.
- "There are no 'merge patches'": merging is pulling the changes you lack ([FAQ](https://pijul.org/faq)). A cherry-pick applies a change and its dependencies, keeps its identity, and "can be repeated without conflicts".
- Undo is `unrecord`, allowed only "if all changes that depend on it are also unrecorded in the same operation" ([unrecord](https://pijul.org/manual/reference/unrecord)). Every change has an inverse in theory, but the current CLI has no command that records one.
- A conflict is a state of the graph, and "a conflict resolution is always a change" ([conflicts](https://pijul.org/manual/conflicts)). Work can go on while one stands.
- The graph is "append-only". Deleting relabels edges and removes nothing.
- Costs: 1.0 has been in beta since January 2022. Disk use was "a major scalability issue" before the 2020 rewrite ([towards 1.0](https://pijul.org/posts/2020-11-07-towards-1.0)). With no single order, "there is no 'true' linear history" ([post](https://pijul.org/posts/2020-12-19-partials)), and reaching an old point needed "very costly chains of unrecords" until tags were added as snapshots ([post](https://pijul.org/posts/2022-01-08-beta)). The tag file format has since been removed from the code again.
- The model orders chunks of bytes. Files and directories already need their own vertex types and four more kinds of conflict. The founding paper leaves "more structured data such as xml trees" to future work ([Mimram and Di Giusto, section 7](https://arxiv.org/abs/1311.3903)).

**Darcs.**
- A repository "is defined as a set of patches", stored as a sequence ([model](https://darcs.net/Using/Model)). "Darcs branches and repositories are the same thing" ([FAQ](https://darcs.net/FAQ)).
- A patch is named by a hash of its name, author, date and log, not of its changes, because commuting it past another patch rewrites its text ([named patches](https://darcs.net/Internals/NamedPatch)). A state is the set of patch identities. An order-independent "Weak Hash" is the XOR of them ([hashes](https://darcs.net/Internals/Hashes)).
- Dependencies are mostly implicit: they are found when two patches fail to commute.
- A pulled patch keeps "the same identifier", and any permitted order "leads to the same exact repository (if not, we have a bug)" ([model](https://darcs.net/Using/Model)).
- Undo is `obliterate` or `unrecord`, refused unless dependent patches go too, or `rollback`, which records the inverse ([commands](https://darcs.net/Using/Commands)).
- In a conflict "all sides of the conflict cancel out" in the recorded state, and a later patch that depends on all of them resolves it.
- Costs: merges could take exponential time in darcs-1 and darcs-2. darcs-3 cuts that "from exponential to merely quadratic" ([changelog](https://hackage.haskell.org/package/darcs/changelog)) and is still marked experimental. Commutation has to be defined "for each possible pair of patch types" ([glossary](https://darcs.net/Glossary)).
- An unfinished proposal gives objects UUIDs so that patches to different objects commute trivially ([PrimsV3](https://darcs.net/Internals/PrimsV3)). That is the property Demiurge's block and record IDs already give it.

**What the two teach.** The benefits are identity for a change across branches, merge as union, and cherry-pick that never duplicates. The costs are a format in which every build must apply changes identically, no natural "moment" (both projects added snapshots or tags to get one), and rules written per data type. Demiurge has several kinds of part (blocks, block order, fields, beats, alternatives, discussion messages) and a story that must stay loadable. Writing commutation rules for those is the cost that mission worldcrafter-ezlm weighed and declined.

### Document apps with a central server

These are the systems in Demiurge's own family: a central server orders the changes.

**Google Docs.**
- A document is "a revision log consisting of a list of these changes", and "to display a document, we replay the revision log from the beginning" ([2010 post on conflict resolution](https://drive.googleblog.com/2010/09/whats-different-about-new-google-docs_22.html)). These posts are from 2010, and nothing newer confirms that today's storage matches.
- The client tracks its last synced revision, its unsent changes and its sent but unacknowledged ones. The server transforms a late change "against all the changes that have been committed since" and gives it the next revision number ([2010 post on collaboration](https://drive.googleblog.com/2010/09/whats-different-about-new-google-docs.html)).
- A state is a revision. The public API's revision ID is "an opaque string", not the number ([Docs API](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents)).
- No branches are documented. The help page offers named versions, restoring one, and "Make a copy" of one ([help](https://support.google.com/docs/answer/190843?hl=en)).
- Conflicts are resolved by transformation and never shown.
- No undo of one old change is documented. Undo in Sheets and Slides is local to the user ([Stewen and Kleppmann](https://arxiv.org/abs/2404.11308)).
- Limits: 40 named versions, and unnamed revisions "may be merged together" ([Drive API](https://developers.google.com/workspace/drive/api/guides/change-overview)).

**Figma, live editing.**
- Stores a tree of objects, each a map of properties. Figma "isn't using true CRDTs" because "our server is the central authority" ([Wallace, 2019](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)).
- Each property takes "the last value that was sent to the server", with no timestamps, "because the server can define the order of events". Nothing is listed as a conflict.
- A client that was offline "downloads a fresh copy of the document, reapplies any offline edits on top".
- The server keeps nothing of a deleted object. Its properties stay in the undo buffer of the client that deleted it.
- A journal numbers every change per file ([reliability post](https://www.figma.com/blog/making-multiplayer-more-reliable/)). What users see as history is checkpoints about every 30 minutes, and named versions.

**Figma, Branching.** The closest shipped product to what Demiurge's worldlines are.
- A branch is "an exact replica of the main file in its current state" ([guide](https://help.figma.com/hc/en-us/articles/360063144053-Guide-to-branching)). You cannot branch a branch ([best practices](https://www.figma.com/best-practices/branching-in-figma/)).
- Updating from main is all or nothing, and so is merging. A conflict is an element changed on both sides. Main and branch are shown side by side and the user picks one for each, or one side for all ([updates](https://help.figma.com/hc/en-us/articles/5665728006423-Get-updates-from-main-files)).
- A merge appears in main's history as one checkpoint, and the detail stays in the branch.
- Undoing a merge means restoring an earlier version of main, which "won't preserve any other changes made to the main file" ([incomplete merges](https://help.figma.com/hc/en-us/articles/5691750511383-Incomplete-merges-or-updates)).
- Figma does not publish the algorithm, the exact unit of conflict, or whether it compares three ways.
- For Demiurge: this is the proposed shape almost exactly. Branches relate only to main, a merge is one entry in main's history, and conflicts are chosen side by side. Demiurge would do better in two places it has already paid for: the unit is a paragraph or field, and a merge can be undone without losing later work.

**Automerge.** The change-based model as a library for documents.
- A change is a group of operations with an actor ID, a sequence number and its dependencies, named by the SHA-256 of its contents ([binary format](https://automerge.org/automerge-binary-format-spec/)). Changes form a graph, and a state is named by its heads.
- `clone` forks and `merge` joins. A concurrent write to one property keeps one value by a fixed rule and leaves the others readable through `getConflicts` until the next write ([conflicts](https://automerge.org/docs/reference/documents/conflicts/)). A concurrent update beats a delete ([merge rules](https://automerge.org/docs/reference/under-the-hood/merge-rules/)).
- There is no built-in undo of a change. Version 1.0 removed undo and redo "for now" ([changelog](https://github.com/automerge/automerge-classic/blob/main/CHANGELOG.md)), and the current API has none.
- Sync compares heads and a Bloom filter of changes ([Kleppmann](https://martin.kleppmann.com/2020/12/02/bloom-filter-hash-graph-sync.html)).
- Costs: history "can't easily be truncated" ([Local-first software](https://www.inkandswitch.com/essay/local-first/)), and a 60,000-character essay with 200,000 edits took just under 4 seconds to load in 2023 ([post](https://automerge.org/blog/merry-commitmas/)).
- For Demiurge: Automerge shows that the change-based model gives branch and merge for free and undo of one change not at all. Demiurge needs the second more than the first.

**Replicache.** The plainest statement of Demiurge's sync pattern.
- A mutation is named by a client ID and a per-client sequence number. "The server is authoritative." On a pull the client "rewinds the state… applies the patch… and then replays any pending mutations on top" ([how it works](https://doc.replicache.dev/concepts/how-it-works)).
- It describes no history, branches or undo for users. Demiurge adds those on the same base.
