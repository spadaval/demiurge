---
schema: atelier.item
schema_version: 3
id: worldcrafter-jy7w
title: Carry one device's changes to another through D1
status: building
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

- [ ] The Worker keeps many worlds in one D1 database: each world's log, its current records and its revision. The schema is a migration file in the repository. Tests run the same SQL the Worker sends.
- [ ] A push lands whole or not at all, and only if it was built on the newest revision. Two pushes built on the same revision can't both land, tested by running them against each other.
- [ ] A push whose answer was lost doesn't land twice, and the device learns that it landed. The server refuses a push that doesn't go on from the last `seq` it holds for that device.
- [ ] A world is created on the server under a new ID, never the local one, and belongs to the Access identity that created it. Another identity can't list, read or write it, or learn that it exists. The owner is the lowercased email in the token, and a token without one is refused.
- [ ] Turning sync on sends the world as it is and the whole log so far, with the state each `start` entry keeps in `historyStates`. A world whose first upload stops halfway isn't offered to other devices, and starting again finishes it.
- [ ] A new device gets the current records first and can write at once. The log follows and can stop and resume. Afterwards both devices hold the same records, entries and start states. A test replays the received log from its start on the second device and gets the same world, on memory and IndexedDB storage.
- [ ] Received entries and the records they change are written in one IndexedDB transaction, with the revision they came from. If anything fails, none of it lands. The same tests run on memory storage.
- [ ] Each device stores the agreed revision, the records as they were at it, and how far its own entries are sent, each moving when `architecture.md` ("A sync") says. Tests cover a refused push, a lost answer, and a lost answer followed by another device's push.
- [ ] When a pull brings an entry with this device's ID and other contents than its own, as after a copied profile, the device takes a new ID for its unsent entries and later ones only. The server ends with one copy of the shared log and both profiles' later work, and the device's history still lists its earlier changes. What the two profiles wrote apart can wait for worldcrafter-tpzx.
- [ ] Received entries keep who made them and why, and aren't recorded as new changes by the receiving device. The log readers go on giving this device's history correctly.
- [ ] When both devices have unsent changes, the sync stops and changes nothing on either side. worldcrafter-tpzx replaces that.
- [ ] No size a world can reach stops it syncing: bundles, start states and single records over D1's row limit are split over numbered rows and joined on reading. Tested with a record over 2 MB. `docs/rebuild/sync.md` describes the split for whatever reads the records later.
- [ ] With no database bound the API answers as it does today when Access isn't set, and the site is served as before. `wrangler.jsonc` gets no database binding.
- [ ] `docs/rebuild/sync.md` describes the new protocol and says the old one is unused. It records what a simulated heavy year takes on the server and what one save sends (mission criterion 6, without requests and sessions).
- [ ] `DB_VERSION` goes from 11 to 12 for sync's stores, and no further. The upgrade is tested on a fixture world made by the build that is live when this starts (master `3c653cbf`, version 11), as mission worldcrafter-cele's `architecture.md` ("Going live") asks. A world made by this item's own build doesn't count.
- [ ] In the storage files shared with mission worldcrafter-cele (`change-log.ts`, `indexeddb.ts`, `indexeddb-history.ts`, `memory.ts`, `memory-history.ts`, `contract.ts`, `types.ts`) this only adds: stores for sync's own state, a write for received entries with their records, and the removal of `who: "device"`. The existing readers (`changes`, `entries`, `log`, `worldAt`, `recordAt`) and the recording in `putLive` and `putTombstone` behave as before. The Report lists every change made to those files.
- [ ] `cd app && bun run check` passes.

## Scope

In: the protocol, the Worker's handlers, the schema, and a client that works on a `StorageAdapter`. Keep `worker/access.ts` and the inference proxy. Remove the record-by-record protocol, client and ledger, moving the helpers other code uses. Leave the `SyncWorld` class exported and bound, answering nothing, until worldcrafter-zcsu deletes it safely. Drop worldcrafter-w1q0 when this lands, since the text it corrects goes.

worldcrafter-cphx (undo, mission worldcrafter-cele) is in review and edits the same storage files. It lands first if it is approved first: merge master in when it does, and say in the Report which conflicts in the shared files were resolved by hand, because the lead has those resolutions reviewed separately. It adds eight batch write kinds and `Workspace.writeOutside`; don't build copies of either. worldcrafter-dpeh builds the combining rule in `app/src/sync/combine/` at the same time, so leave that directory alone.

Out: combining, any screen, stored requests and agent sessions, versions other than the active one, and Cloudflare setup.
