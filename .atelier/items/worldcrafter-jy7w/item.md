---
schema: atelier.item
schema_version: 3
id: worldcrafter-jy7w
title: Carry one device's changes to another through D1
status: approved
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-psh6
implementers:
- thread:delegated-task:command%3Amcp%3Ac02917b4-bf4b-4df9-864a-7935c3acae5a%3Adelegate-task%3Aaa15ed81-dc35-46b8-a9e2-64d705e8221f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:01.240Z
---

## Goal

What one device writes reaches another through D1, end to end, while only one of them has unsent changes. This proves the protocol, the tables and the log exchange before anything has to be combined.

It runs in tests, with the Worker in the same process. The app doesn't call it yet and nothing is deployed.

## Done when

- [x] The Worker keeps many worlds in one D1 database: each world's log, its current records and its revision. The schema is a migration file in the repository. Tests run the same SQL the Worker sends.
- [x] A push lands whole or not at all, and only if it was built on the newest revision. Two pushes built on the same revision can't both land, tested by running them against each other.
- [x] A push whose answer was lost doesn't land twice, and the device learns that it landed. The server refuses a push that doesn't go on from the last `seq` it holds for that device.
- [x] A world is created on the server under a new ID, never the local one, and belongs to the Access identity that created it. Another identity can't list, read or write it, or learn that it exists. The owner is the lowercased email in the token, and a token without one is refused.
- [x] Turning sync on sends the world as it is and the whole log so far, with the state each `start` entry keeps in `historyStates`. A world whose first upload stops halfway isn't offered to other devices, and starting again finishes it.
- [x] A new device gets the current records first and can write at once. The log follows and can stop and resume. Afterwards both devices hold the same records, entries and start states. A test replays the received log from its start on the second device and gets the same world, on memory and IndexedDB storage.
- [x] Received entries and the records they change are written in one IndexedDB transaction, with the revision they came from. If anything fails, none of it lands. The same tests run on memory storage.
- [x] Each device stores the agreed revision, the records as they were at it, and how far its own entries are sent, each moving when `architecture.md` ("A sync") says. Tests cover a refused push, a lost answer, and a lost answer followed by another device's push.
- [x] When a pull brings an entry with this device's ID and other contents than its own, as after a copied profile, the device takes a new ID for its unsent entries and later ones only. The server ends with one copy of the shared log and both profiles' later work, and the device's history still lists its earlier changes. What the two profiles wrote apart can wait for worldcrafter-tpzx.
- [x] Received entries keep who made them and why, and aren't recorded as new changes by the receiving device. The log readers go on giving this device's history correctly.
- [x] When both devices have unsent changes, the sync stops and changes nothing on either side. worldcrafter-tpzx replaces that.
- [x] No size a world can reach stops it syncing: bundles, start states and single records over D1's row limit are split over numbered rows and joined on reading. Tested with a record over 2 MB. `docs/rebuild/sync.md` describes the split for whatever reads the records later.
- [x] With no database bound the API answers as it does today when Access isn't set, and the site is served as before. `wrangler.jsonc` gets no database binding.
- [x] `docs/rebuild/sync.md` describes the new protocol and says the old one is unused. It records what a simulated heavy year takes on the server and what one save sends (mission criterion 6, without requests and sessions).
- [x] `DB_VERSION` goes from 11 to 12 for sync's stores, and no further. The upgrade is tested on a fixture world made by the build that is live when this starts (master `3c653cbf`, version 11), as mission worldcrafter-cele's `architecture.md` ("Going live") asks. A world made by this item's own build doesn't count.
- [x] In the storage files shared with mission worldcrafter-cele (`change-log.ts`, `indexeddb.ts`, `indexeddb-history.ts`, `memory.ts`, `memory-history.ts`, `contract.ts`, `types.ts`) this only adds: stores for sync's own state, a write for received entries with their records, and the removal of `who: "device"`. The existing readers (`changes`, `entries`, `log`, `worldAt`, `recordAt`) and the recording in `putLive` and `putTombstone` behave as before. The Report lists every change made to those files.
- [x] `cd app && bun run check` passes.

## Scope

In: the protocol, the Worker's handlers, the schema, and a client that works on a `StorageAdapter`. Keep `worker/access.ts` and the inference proxy. Remove the record-by-record protocol, client and ledger, moving the helpers other code uses. Leave the `SyncWorld` class exported and bound, answering nothing, until worldcrafter-zcsu deletes it safely. Drop worldcrafter-w1q0 when this lands, since the text it corrects goes.

worldcrafter-cphx (undo, mission worldcrafter-cele) is in review and edits the same storage files. It lands first if it is approved first: merge master in when it does, and say in the Report which conflicts in the shared files were resolved by hand, because the lead has those resolutions reviewed separately. It adds eight batch write kinds and `Workspace.writeOutside`; don't build copies of either. worldcrafter-dpeh builds the combining rule in `app/src/sync/combine/` at the same time, so leave that directory alone.

Out: combining, any screen, stored requests and agent sessions, versions other than the active one, and Cloudflare setup.

## Report

One device's changes now reach another through D1, with their history. It runs in tests only: nothing in the app calls it, nothing is deployed, and `wrangler.jsonc` has no database binding. `docs/rebuild/sync.md` describes the protocol, what a device keeps, how rows are split and what it costs.

### Round 2: the five findings of 1-cxvd

All five were real and are fixed, each with a test that fails without its fix.

1. **Records missing from a page.** Each answer of the Worker's is now read in one batch, so SQL works out what fits a page and no push can land in between. `pull` uses the same query; it could not lose anything before, because bundles only get added. Two siblings had the same gap. `status` read the revision and the last entry held at two moments. `openWorld` asked what the server holds under this device's ID before it read the records, so a push from a copied profile in between left the new device unable to ever send; it now asks after. I ran the new SQL against D1 in `workerd` again, and both devices ended up the same.
2. **An annotation's document.** `packed` falls back on the agreed records, which hold any annotation another device made. Only plain edits need this: an entry that makes or deletes an annotation names the document itself.
3. **`recordAt` after a second rename.** An entry of this device's is looked up by its newest ID, whichever it is under. `rename` no longer leaves the old ID a start whose state it doesn't have.
4. **Received entries dropped.** `whenAll` skipped its work when there was nothing to wait for, and now does it at once. Both adapters also check received entries whole before storing any (`checkReceived`). That refuses more than the finding named: a `start` without its state, a state without its start, another device's entry, and an entry twice.
5. **`fetchLog` stalling.** Its cap counts what was stored, not requests, so every call gets further.

### Merged with worldcrafter-cphx after approval

Undo imported `canonicalJson` and `hashRecord` from `sync/state`, which this item removed, so the merged tree did not type-check. `c6841ff5` points `undo/plan.ts` and `undo/undo.ts` at `storage/canonical.ts`, where the same functions now are. Git merged every file by itself, no conflict was resolved by hand, and nothing else on `master` uses what this item removed.

`bun run check` passes on the merged tree: 4,840 tests in 190 files. A throwaway test also sent worldcrafter-cphx's eight batch kinds, an undo and a redo from one device to another, on memory, IndexedDB and a world upgraded from version 11. Both devices held the same records after each sync.

**For whoever applies received changes in the app:** a sync that lands between an undo's read and its write is overwritten by the undo. An undo waits in up to five queues (trees, outlines, timelines, World entries, story), so applying has to hold all five, and not only the story's as `architecture.md` says. Nothing in the app syncs yet, so no writing is at risk today.

### Know before merging

- **The inference proxy now refuses a token without an email too.** The Worker checks Access once for sync and the proxy, so a service token can no longer use the proxy. Nothing is configured to do so today.
- **After a copied profile is found, a sync that stops can still have changed names.** The device takes its new ID first and then stops with `both_changed`. Its records and what it agreed with the server stay as they were, and trying again takes no further ID.
- **A single entry travels in one request with every record it changed**, which has to fit in a Worker's 128 MB of memory. Everything else is cut into parts. A simulated year's whole world is 4 MB.
- **No script compares a real database's records with its log yet** (decision 4 mentions one). The tests do it for theirs. It would suit worldcrafter-zcsu, which has a real database to run it on.
- **Drop worldcrafter-w1q0 when this lands.** The text it corrects is gone. I left that to the lead, because `atelier drop` commits on `master`.

### What it costs

`bun run measure:sync` is new. A heavy year takes 112 MB on the server, under the mission's 150 MB, with a sync after every save. The busiest day writes 2,100 rows of the 100,000 a free plan allows. One save sends 10 KB at the median. A new device downloads 3.8 MB of records before writing can start, and 70 MB of log in the background. The year is extrapolated from three simulated days, and the times are from a busy machine.

### The real D1

I ran the Worker's code, the migration and the client by hand against D1 in `workerd`, Cloudflare's runtime, on this machine. Of five pushes racing for one revision one landed, and the other four left nothing behind. A 2.8 MB record, 1,500 deletions in one push and a second identity also behaved as in the tests. This settles `architecture.md`'s assumption that `bun:sqlite` runs the same SQL, except for Cloudflare's own servers. The script isn't in the repository, since it needs Miniflare, which the app doesn't depend on.

### Changes to the files shared with worldcrafter-cele

`master` had nothing from worldcrafter-cphx when I submitted either round. It was merged in after approval, without a conflict.

Three of these go further than adding. In `indexeddb-history.ts` the readers now look an entry up through `lineSpans`, because a device that took a new ID has its log under two. For a log with one ID, which is every log today, they ask for the same entries as before. In the same file one helper is renamed, and `whenAll` now runs its work when it is given no requests, which none of the callers from before this item do. The existing storage contract tests pass, changed only where they used `who: "device"`.

- `change-log.ts`: removed `who: "device"`. Added `LineStep`, `LineSpan`, `lineSpans`, `ChangeMade` and `receiveEntry`.
- `indexeddb.ts`: `DB_VERSION` 12, whose step calls `createSync`. Added the `sync` member with `readSync`, `writeForSync` and `writeRecord`. The three lines that write the Versions token moved into `putWorkingToken`, so that sync's write can use them. `putLive` and `putTombstone` are untouched. One comment names a moved file.
- `indexeddb-history.ts`:
  - exported the store names, row types and the helpers `within`, `whenAll` and `activeVersion`. `then` is exported as `onSuccess`, since Biome refuses an export called `then`;
  - `LogRow` has an optional `line`, and `add` keeps it when it moves `next`;
  - `readEntries`, `readLog`, `readStarts`, `readWorldAt` and `readRecordAt` read through `lineSpans`, with `deviceAt`, `getSpans`, `joined` and `getChange` new;
  - `readRecordAt` looks up an entry of this device's by the device's newest ID;
  - `readStarts` leaves out a start at `seq` 0, which only a world opened from the server has.
- `memory.ts`: added `createSync` and the `sync` member.
- `memory-history.ts`: `device` can change, and other devices' logs are kept. Added `place`, `receive`, `open`, `rename`, `details` and `range`. `worldAt` accepts a start at `seq` 0. `recordAt` answers for received entries.
- `types.ts`: added `StorageAdapter.sync`. The comment on `sync_conflict` says nothing writes it now.
- `contract.ts`: three uses of `who: "device"` are now `"app"` or `"agent"`.

The new stores and writes are in `sync-store.ts` and `indexeddb-sync.ts`.

### Other changes a reviewer may not expect

- `keptEdit` in `trees/records.ts` is gone: only the old sync made `copy` records. Reading and settling them stays.
- `trees/sync.test.ts` became `two-devices.test.ts`. It and `wiki.test.ts` now swap records with a small test helper, `test/exchange.ts`, because the old client they used is gone.
- `watchStoryWrites` in `app/bible.ts` also refreshes after a sync writes story records.
- `openChrome` in `app/scripts/chrome.ts` now closes Chrome and deletes its profile when a script fails or is stopped. Before, each such run left about 170 MB in `/tmp`.
- `measure:history` shares its browser code with the new script. It still gives the published 118 MB.
- `PRODUCT.md`, `history.md` and `story-trees.md` no longer describe the old sync's behaviour.

### Checks

`cd app && bun run check` passes on the round 2 code: 4,691 tests in 182 files, none failing. I ran it with `TMPDIR=/var/tmp`, because `/tmp` on this machine is a memory disk that other threads had filled in round 1.

I also broke the client on purpose in six places to see whether its tests notice. Two breaks went unnoticed at first, and both now have a test: records that change while they download, and a server that keeps refusing the first upload.

### Responses

- 1-cxvd.1: fixed in 53ccf78aee4acd3a2f1da00f0483c7a2efaa88d2
- 1-cxvd.2: fixed in 53ccf78aee4acd3a2f1da00f0483c7a2efaa88d2
