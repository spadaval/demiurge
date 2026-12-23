---
schema: atelier.item
schema_version: 3
id: worldcrafter-dpeh
title: Prove the rebase rule on three simulated devices before it touches storage
status: building
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Ac02917b4-bf4b-4df9-864a-7935c3acae5a%3Adelegate-task%3A897e2135-021f-4c88-833b-6500cc98b654
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T06:04:53.147Z
---

## Goal

The rule for combining what two devices wrote apart ("A sync" in the mission's `architecture.md`, decision 3 in `decisions.md`) is where writing can be lost. Its present wording has never been reviewed and has only been checked by hand. This item writes the rule as pure functions and runs it on three simulated devices and a simulated server, in memory, before worldcrafter-jy7w's storage and worldcrafter-cphx's undo exist. worldcrafter-tpzx then wires the same functions to storage and runs the same test there.

The test is trusted over the prose. Where they disagree, the Report says where, with the failing sequence, and names the rule that passes. Two choices were made on purpose against an earlier reviewer and should be kept unless the test shows they lose writing: an open conflict is updated on a retry, never dropped and worked out again, and a restore is recorded as differences and merged like any other change.

## Ready for review

- [ ] `merge(agreed, server, local)` is a pure function over a world's records. It follows every row of decision 3 for the parts `splitRecord` gives, with a named test for each row, for paragraphs, titles, story fields, `sceneOrder`, beats, alternatives, tree nodes and the messages of a discussion. It writes no conflicts into the world it returns.
- [ ] A block that one device moved, accepted out of an AI segment (`children:<segment>` to `order`) or deleted while the other edited it is in the document exactly once.
- [ ] Rebasing gives each unsent entry the difference between two neighbouring merged states, and keeps its device, `seq`, time, change ID and kind. Each `before` is what stood there, an entry left with no difference stays, empty, and entries on records nobody else changed come out unchanged.
- [ ] A rebased entry still describes what its change did to each part it kept: for every part in it, `after` is what the device's world holds once the entry is applied. Mission worldcrafter-cele's undo compares the current part with `after` before it takes a change back, and its lead asked for this as a tested property.
- [ ] A simulated server keeps a revision, the log in order, the current records and the last `seq` of each device. It takes a push only if it was built on the newest revision and goes on from that device's last `seq`. A simulated device keeps the agreed revision, the records at it, and how far its entries are sent, and each moves when "A sync" says.
- [ ] Conflicts follow `architecture.md` ("A conflict is a record"): one open conflict for a part, updated on a retry, offering the newest other text only, and left alone when what arrived was about something else. Taking the other text beats a dismissal made apart, and two devices that take different texts make a new clash. Each has a named test.
- [ ] A property test runs three devices through long seeded random runs: edits, deletes, block and scene moves, accepted AI text, a change undone (a part goes back to an entry's `before` only if it still holds that entry's `after`), a restore of an earlier state recorded as differences, replies in one discussion, going offline, and syncs that fail before, during and after the server takes the push, including an answer lost before another device pushes. After every device has synced it checks:
  - every device and the server hold the same records, compared one by one, and `storyFromRecords` loads them;
  - replaying the server's log from its start gives the server's records at every revision, and a world `storyFromRecords` loads after every entry;
  - every text or field a device saved is in the final world, or was replaced or deleted by a change made with it in view, or is in a conflict with its text;
  - no part has two open conflicts, and no device's newer text was replaced by its own older text.
- [ ] The named sequences of worldcrafter-tpzx hold here: one device edits the same paragraph before each of the other's two tries, with typing in between; the second arrival is about something else and the first conflict is still listed; an edit made and undone while apart doesn't touch the other device's change to that part; undoing the later of two clashing edits brings back the other device's text; an edit to a document deleted elsewhere, undone, removes the document again.
- [ ] A failing run prints its seed and the shortest sequence the test could reduce it to. The run inside `bun run check` takes under 20 seconds on this machine. A longer run has a script in `app/scripts/` or an environment variable, and the Report gives the seeds, lengths and time of the longest run made.
- [ ] No file outside `app/src/sync/combine/` and `app/scripts/` changes, and nothing is added to `package.json`. In particular no storage adapter, history store, worker or workspace file.
- [ ] `cd app && bun run check` passes.

## Scope

In: the merge, the rebase, the conflict rule, a model of the server and of a device, and the property test, all in memory on plain records and `HistoryEntry` values from `app/src/storage/change-log.ts`.

Out: IndexedDB, D1, the Worker and the protocol (worldcrafter-jy7w), applying a result to storage and the real undo (worldcrafter-tpzx), open editors and screens (worldcrafter-avfl), stored requests and agent sessions, and versions other than one.

The conflict record's final format and collection belong to worldcrafter-tpzx. Here it only needs the fields the rule reads.
