# What the code allows

Read on 2026-12-25 at master `9d3401b2`, by the planner and by a second agent that had not written the first draft. [docs/shaping/version-model.md](../../../docs/shaping/version-model.md) ("How versions work today") has the full account, with files and functions. This page has what the items need. It is a living document: the lead keeps it current as code lands.

## The merge

The construction below was run on small hand-made worlds in a script outside the repository. It has no test in the repository yet.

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

Not tried: discussions, passages, AI segments, a world of real size, and states that have been apart for weeks.

## Where a base can be kept

A `start` entry stores a whole state in `historyStates` under `[device, seq, collection, key]`, and `storage.sync.details` attaches that state to the push that carries the entry. So a state stored with an entry already reaches the server and other devices.

`Assumption: a merge can store its base the same way, with the entry that records the merge; verified by: worldcrafter-qmmy for storage, and worldcrafter-9xrl for sync.`

## What already travels

- Every version's entries. `nextEntries` in `app/src/sync/client.ts` doesn't filter by version.
- The state of each `start`, and `checkout` entries.

What doesn't: a version's details row (`["details", id]` in `historyMeta`), `records` rows on the server for any version but Main, and agreed records on a device for any version but Main. Combining already takes one version at a time (`asDifferences`).

`finish` in `app/src/worker/worlds.ts` counts `records` rows across all versions, and `scripts/sync-server` reads only Main's.

## Where `main` means Main

`docs/shaping/version-model.md` lists them under "Main". In short: the default open version, `editVersion`, `onMain` and the first upload and download in `sync/client.ts`, `generate/shared-settings.ts`, `makeMain`, `history-file.ts`, the in-memory store, upgrade step 13, `draftTabs`, the order of the list, and the server's check script.

## Seams

- **`app/src/undo/` and the history readers are being changed by worldcrafter-giw1.** worldcrafter-qmmy adds a file beside `undo/world.ts` and changes little in it. worldcrafter-9xrl waits for worldcrafter-giw1.
- **`mainChangesSince` reads one device's index.** It goes with `base`.
- **The parked copy** of a version exists because a device's log lacks other devices' entries. Once worldcrafter-giw1 reads every device's entries in one order it may be only a cache. Nothing here depends on removing it.
- **A named moment** finds its entry by change ID and `seq`, without the device, because a copied profile can change a device's ID (`renameDevice` in `indexeddb-sync.ts`). Anything new that points at an entry does the same.
- **Mission worldcrafter-9t1b** moves the version controls (worldcrafter-swgq) and rebuilds the history screens (worldcrafter-kdz0). Its lead and this one agree who edits `app/src/app/versions-dialog.tsx` when.
- **A migration** has to be applied to the live database before `master` is pushed (`docs/rebuild/sync.md`, "Deploying"). Only worldcrafter-5vtw, and perhaps worldcrafter-9xrl, add one.

## Hot files

`app/src/storage/versions.ts`, `indexeddb-versions.ts`, `change-log.ts`, `indexeddb-history.ts`, `indexeddb-sync.ts`, `app/src/sync/client.ts`, `app/src/undo/world.ts`. Keep one item at a time in them.
