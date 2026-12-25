# What the code allows

Read on 2026-12-25 at master `9d3401b2`, by the planner and by a second agent that had not written the first draft. [docs/shaping/version-model.md](../../../docs/shaping/version-model.md) ("How versions work today") has the full account, with files and functions. This page has what the items need. It is a living document: the lead keeps it current as code lands.

## The merge

worldcrafter-qmmy built this as `mergeVersion` in `app/src/undo/merge.ts`, with `combineVersions` as the construction below. `app/src/undo/merge.test.ts` and the trial in `app/src/undo/merge-trial.ts` (`bun scripts/merge-trial.ts`) cover it. When a base is in doubt, `S` is `agreedBase` of `app/src/undo/agreed.ts` (decision 4).

```
S = the base, M = the version changed, V = the version brought in
server  = remember(worldOf(S), [one entry: changesBetween(S, M)])
entries = [one entry: changesBetween(S, V)]
result  = rebase(worldOf(S), server, entries)
```

`rebase`, `remember`, `worldOf` and `changesBetween` are in `app/src/sync/combine/`. `result.world` is what M becomes and `result.conflicts` is what to list.

What the caller must do:

- **Go through `remember`.** A plain state in place of `server` loses the listing when one side deleted what the other edited.
- **Take conversations and agent records out first.** `talkRecords` keep the rule of `gainedTalk` in `app/src/undo/world.ts`. `agentRecords` hold the model settings with their API keys, which are never merged.
- **Check the result.** `rebase` doesn't check that a world loads. `combinedProblem` in `combine/loads.ts` does.
- **Write the conflicts separately.** `planOf` in `undo/world.ts` skips whatever `undoable` in `undo/plan.ts` refuses, and that includes conflict records.
- **Give the two entries fixed IDs.** A listed text is known by its words and the change it came from (`listedKey` in `combine/conflicts.ts`). A new ID at each merge would list one text twice.
- **Turn any `start` into differences.** `rebase` refuses a `start`. With one difference on each side none arises, but a caller that passes real entries must run them through what `asDifferences` in `combine/stored.ts` does. It is private to that file.

Still not tried: a real world of Sumeet's, and states that have been apart for weeks of real writing. The trial covers hundreds of random edits a side.

## Where a base is kept

A base is not a `start`, and must not be stored as one. The plan first assumed it could be, and its review showed why not:

- A `start`'s stored state is its own version's state right after that entry (`replayTo`, `readRecordAt`, `asDifferences`). A base is the other version's state.
- Rebasing an unsent `start` turns it into differences and deletes its state (`rewrite` in `indexeddb-sync.ts`). A base has to stay as it was stored: what another device wrote in the meantime is then simply a change since the base.
- `readDetails`, `checkReceived`, `receive`, `renameDevice`, `readArchive` and `restoreArchive` each handle stored states only as starts.

The contract:

- **The entry that records a merge is an `edit`,** so `undoChange` takes it back part by part.
- **A base is a state stored under a key of its own** in `historyStates`, apart from starts and parked copies. `findStart` and `replayTo` never see it. It is not changed by a rebase, it moves with its device's ID in `renameDevice`, and a backup carries it.
- **The list of bases for a version and the one it came from is in the version's details row,** oldest first: for each, the key of its state and the change ID of the merge that set it. The first is the version's own `start`. Decision 4 says when a base stops counting.
- **Putting bases in doubt is part of the write that undoes or restores.** `undoChange` and `restoreWorld` run in one version. The list belongs to the pair and is in the child's row, whichever of the two was changed.
- **A device that has opened a world from the server and has not fetched its log yet** may lack a base's state. It says the history is still arriving and doesn't merge.
- **Sync of the states and the list** is worldcrafter-9xrl's: a field of their own beside `starts` in what a push carries, not `starts` itself.

Verified by worldcrafter-qmmy: a version's details row carries the list without an upgrade step, since a row without one reads as "the start is the only base".

**Doubt.** `doubtBases` in `app/src/undo/bases.ts` is the one function that decides which bases a change puts in doubt, and every change that isn't an ordinary edit calls it. A label for a new kind of change has to be named there or it doesn't compile. A base in doubt keeps its state and is marked `inDoubt` in the list; a version whose start is in doubt has `startInDoubt`. A backup with history that holds a merge has file version 9.

**One change brought across** (worldcrafter-x09s) is `bringChange` in `app/src/undo/bring.ts`, callable without the dialog. It is an ordinary edit to `doubtBases` and to `goesBack`. Undoing or redoing one isn't: `reaches` in `storage/versions.ts` names it with the undoing of a merge, because after a merge the source version would lose its own text.

**Sync and doubt.** `takeIn` in `app/src/sync/client.ts` works out `reachOfReceived` and passes `live.doubts`, and one line in `writeSync` (`app/src/storage/indexeddb-sync.ts`) applies it. How far another device went back can't be compared with this device's own `seq`s, so all the pair's bases go in doubt. worldcrafter-giw1 and worldcrafter-9xrl keep that line.

## What a merge writes into

`storage.batch()` writes to the open version, and a version that isn't open is a parked copy or a replay. So a merge changes the open version (decision 3), and needs no ticket in `app/src/app/history-session.ts` and no way to write a parked version.

## Sync of versions: what worldcrafter-9xrl settles

- **One push, one version.** A push names one `version` today (`protocol.ts`, `worlds.ts`) while `nextEntries` returns every version's entries. Planner's default: a push ends where the next entry is of another version. The fingerprint is then of one version too.
- **Opening a world from the server.** `openWorld` runs before `fetchLog` and asks for `version: MAIN`. It has to learn which versions there are, with their names, archive state and source, and which is Main, and fetch the records of the one it opens. The server has no table or field for any of that.
- **A migration.** Keeping versions and the Main role on the server takes one, in worldcrafter-9xrl or worldcrafter-6sjz.
- **An upgrade step.** `syncRecords` in `indexeddb-sync.ts` is keyed `[collection, key]`, with no version. Agreed records for each version need a step that only adds.

## What already travels

- Every version's entries. `nextEntries` in `app/src/sync/client.ts` doesn't filter by version.
- The state of each `start`, and `checkout` entries.

What doesn't: a version's details row (`["details", id]` in `historyMeta`), `records` rows on the server for any version but Main, and agreed records on a device for any version but Main. Combining already takes one version at a time (`asDifferences`).

`finish` in `app/src/worker/worlds.ts` counts `records` rows across all versions, and `scripts/sync-server` reads only Main's.

## Where `main` means Main

`docs/shaping/version-model.md` lists them under "Main". They are of three kinds.

**Follow the role** once worldcrafter-6sjz lands: the default open version, `editVersion`'s guards, `onMain` and the first upload and download in `sync/client.ts`, `makeMain`, the order of the list, and the server's check script.

**Keep the ID `main`,** because they are stored keys or history: `draftTabs` in `app/history-session.ts`, which leaves the keys of the version with that ID unprefixed; upgrade step 13 (`createVersions`, `renameToMain`); and `history-file.ts` reading a backup with no role in it. Criterion 5's check leaves these out.

**To be settled by worldcrafter-6sjz:** `generate/shared-settings.ts`. `MODEL_SETTINGS_KEY` is under `STORY_IDENTITY_PREFIX`, so `stateOf` puts it in every version's state and `createVersion` copies it into every fork. If the settings followed the role, making an older version Main would put its copy, with old API keys, over the current ones.

## Seams

- **`app/src/undo/` and the history readers are being changed by worldcrafter-giw1.** worldcrafter-qmmy adds a file beside `undo/world.ts` and changes little in it. worldcrafter-9xrl waits for worldcrafter-giw1.
- **`mainChangesSince` reads one device's index.** It goes with `base`.
- **The parked copy** of a version exists because a device's log lacks other devices' entries. Once worldcrafter-giw1 reads every device's entries in one order it may be only a cache. Nothing here depends on removing it.
- **A named moment** finds its entry by change ID and `seq`, without the device, because a copied profile can change a device's ID (`renameDevice` in `indexeddb-sync.ts`). Anything new that points at an entry does the same.
- **Mission worldcrafter-9t1b** moves the version controls (worldcrafter-swgq) and rebuilds the history screens (worldcrafter-kdz0). Its lead and this one agree who edits `app/src/app/versions-dialog.tsx` when.
- **A migration** has to be applied to the live database before `master` is pushed (`docs/rebuild/sync.md`, "Deploying"). worldcrafter-5vtw adds one, and worldcrafter-9xrl or worldcrafter-6sjz another.
- **`undoState` in `app/src/undo/undo.ts` reads the open version's entries.** Finding whether a merge in another version is undone needs it to take a version.
- **Undo's reports and dismissed marks are kept for the whole world,** under `undo-reports/<hash of the undo's ID>` and by block and change ID. A change brought across therefore gets an ID of its own (decision 6).

## Hot files

`app/src/storage/versions.ts`, `indexeddb-versions.ts`, `change-log.ts`, `indexeddb-history.ts`, `indexeddb-sync.ts`, `app/src/sync/client.ts`, `app/src/undo/world.ts`. Keep one item at a time in them.
