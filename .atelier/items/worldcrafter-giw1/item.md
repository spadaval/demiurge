---
schema: atelier.item
schema_version: 3
id: worldcrafter-giw1
title: List every device's changes in History, in one order, and undo them
status: open
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T00:47:03.474Z
---

## Goal

History lists what every device wrote. On the phone the writer can see what the laptop's agent did an hour ago, and undo it. Today the laptop's entries are already stored on the phone, but History, undo and "the world at this moment" read only this device's log, because every history index begins with the device and is walked by that device's `seq`.

Sumeet asked for this on 2026-12-25, as the half of worldcrafter-m2op that doesn't wait for the history redesign (worldcrafter-kdz0).

## Ready for review

- [ ] `storage.history` lists every device's changes to a document, a paragraph and the world in one order, the same on every synced device. Synced entries go in the order of the server's revisions, and this device's unsent entries after them in `seq` order. No clock orders anything.
- [ ] `worldAt` and `recordAt` rebuild the world and a record at an entry from another device.
- [ ] The History screens on master (a document's History, the world's history, the line under an agent's turn) show another device's changes without a change to their layout.
- [ ] Undoing another device's change works as `undoChange` does for this device's, and the result reaches that device by sync.
- [ ] Undoing the same change on two devices while apart ends with it undone once, tested.
- [ ] A world that never synced, and one on a build from before this, read their history as they do today. Any change to the stored indexes is an upgrade step that a failure leaves harmless.
- [ ] A document with 5,000 changes opens its History as fast as `bun run check:history` requires today.
- [ ] `docs/rebuild/history.md` ("Reading it") and `docs/rebuild/sync.md` say how the log is read across devices.
- [ ] `cd app && bun run check`, `bun run build`, `bun run check:history` and `bun run check:sync` pass.

## Scope

In: the readers in `app/src/storage/` (`indexeddb-history.ts`, `memory-history.ts`, `change-log.ts`), what `storage.sync` keeps about which entries each revision holds, and `app/src/undo/`.

Out, left to worldcrafter-m2op: showing which device made a change, reaching a conflict from the change that caused it, saying that older history is still arriving, and refreshing a Show and Undo line that is already open. Out too: other versions than Main (worldcrafter-9xrl), and any new screen (worldcrafter-kdz0).

The prototype bar holds (mission notes, 2026-12-24): only lost writing, devices ending different, or harm to writers without sync blocks this. Count rare nuisances and list them.
