---
schema: atelier.item
schema_version: 3
id: worldcrafter-dpeh
title: Prove the rebase rule on three simulated devices before it touches storage
status: in_review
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

- [x] `merge(agreed, server, local)` is a pure function over a world's records. It follows every row of decision 3 for the parts `splitRecord` gives, with a named test for each row, for paragraphs, titles, story fields, `sceneOrder`, beats, alternatives, tree nodes and the messages of a discussion. It writes no conflicts into the world it returns.
- [x] A block that one device moved, accepted out of an AI segment (`children:<segment>` to `order`) or deleted while the other edited it is in the document exactly once.
- [x] Rebasing gives each unsent entry the difference between two neighbouring merged states, and keeps its device, `seq`, time, change ID and kind. Each `before` is what stood there, an entry left with no difference stays, empty, and entries on records nobody else changed come out unchanged.
- [x] A rebased entry still describes what its change did to each part it kept: for every part in it, `after` is what the device's world holds once the entry is applied. Mission worldcrafter-cele's undo compares the current part with `after` before it takes a change back, and its lead asked for this as a tested property.
- [x] A simulated server keeps a revision, the log in order, the current records and the last `seq` of each device. It takes a push only if it was built on the newest revision and goes on from that device's last `seq`. A simulated device keeps the agreed revision, the records at it, and how far its entries are sent, and each moves when "A sync" says.
- [x] Conflicts follow `architecture.md` ("A conflict is a record"): one open conflict for a part, updated on a retry, offering the newest other text only, and left alone when what arrived was about something else. Taking the other text beats a dismissal made apart, and two devices that take different texts make a new clash. Each has a named test.
- [x] A property test runs three devices through long seeded random runs: edits, deletes, block and scene moves, accepted AI text, a change undone (a part goes back to an entry's `before` only if it still holds that entry's `after`), a restore of an earlier state recorded as differences, replies in one discussion, going offline, and syncs that fail before, during and after the server takes the push, including an answer lost before another device pushes. After every device has synced it checks:
  - every device and the server hold the same records, compared one by one, and `storyFromRecords` loads them;
  - replaying the server's log from its start gives the server's records at every revision, and a world `storyFromRecords` loads after every entry;
  - every text or field a device saved is in the final world, or was replaced or deleted by a change made with it in view, or is in a conflict with its text;
  - no part has two open conflicts, and no device's newer text was replaced by its own older text.
- [x] The named sequences of worldcrafter-tpzx hold here: one device edits the same paragraph before each of the other's two tries, with typing in between; the second arrival is about something else and the first conflict is still listed; an edit made and undone while apart doesn't touch the other device's change to that part; undoing the later of two clashing edits brings back the other device's text; an edit to a document deleted elsewhere, undone, removes the document again.
- [x] A failing run prints its seed and the shortest sequence the test could reduce it to. The run inside `bun run check` takes under 20 seconds on this machine. A longer run has a script in `app/scripts/` or an environment variable, and the Report gives the seeds, lengths and time of the longest run made.
- [x] No file outside `app/src/sync/combine/` and `app/scripts/` changes, and nothing is added to `package.json`. In particular no storage adapter, history store, worker or workspace file.
- [x] `cd app && bun run check` passes.

## Scope

In: the merge, the rebase, the conflict rule, a model of the server and of a device, and the property test, all in memory on plain records and `HistoryEntry` values from `app/src/storage/change-log.ts`.

Out: IndexedDB, D1, the Worker and the protocol (worldcrafter-jy7w), applying a result to storage and the real undo (worldcrafter-tpzx), open editors and screens (worldcrafter-avfl), stored requests and agent sessions, and versions other than one.

The conflict record's final format and collection belong to worldcrafter-tpzx. Here it only needs the fields the rule reads.

## Report

The rule holds, after changes to it. The wording in `architecture.md` loses writing in two cases, both found by the random test, so worldcrafter-jy7w and worldcrafter-tpzx need the changes below before they build on it.

### Where the test and the prose disagree

1. **"Takes out the agreed text if it is listed" loses a text.** A lands a text. B combines and lists it, but its push is refused, because C has landed a text of its own, also listing A's. On B's retry the prose drops A's text from the list, though neither B nor C had replaced it with it in view.
   - Failing sequence (seed 334, 80 steps): B editBlock 0 3 3, A editBlock 10 3 4, C editBlock 8 9 1, C sync 3 1 5, B pull 10 8 9.
   - Rule that passes: the text in place and the listed texts are one set for each part, and the two devices' sets are merged three ways (`combineTexts` in `conflicts.ts`).
   - Named test: "a third device wrote over a text it never saw: that text stays listed".
2. **The three states are not enough once a deletion is outlived.** When a device keeps a record another deleted, the agreed state forgets the record. If a second device keeps it too, or the deletion is undone, untouched old paragraphs pass for new writing, or a returning text is overwritten unlisted.
   - Failing sequence: seed 101173, 80 steps. Named test: "two devices each keep a deleted document for an edit of their own".
   - Rule that passes: the device also keeps `outlived`, the last text it had in common with the server for each record it kept (`stillHeld` and `inCommon` in `merge.ts`).

Both deliberate choices stand: an open conflict is updated on a retry, and a restore is recorded as differences. The test found no loss from either.

### What worldcrafter-jy7w and worldcrafter-tpzx need to know

- `outlived` must be stored, and written in the transaction that moves the agreed revision.
- `rebase` takes the entries that arrived, in order, not only the server's records at the end. It needs what a record said when it was deleted. A pull that sent records without their entries would not do.
- A push's records need not be kept until its answer is known. The agreed state can be worked out from the entries sent.
- A restore should leave conflict records alone.
- When both devices replied, the topic gets `session: null, answered: 0`, and a waiting question gets `run: 1`. `app/src/talk` needs a follow-up for that: `take` falls back to the topic's session ID, and an answer already on its way may not match.

### Choices the prose leaves open

- Fields that only make sense together combine as one: a count's total and `of`, a position's start, end and precision, a scene's book and chapter, a topic's status and closing time.
- An AI segment is there exactly while a block is in it, and is never listed. Neither are the agent's record marks. Lists of pruned and removed tree nodes combine as lists.
- An alternative one device deleted and the other chose stays, and is listed.

### Behaviour to know about

- A document kept after a deletion comes back as it stood when it was deleted. A paragraph its writer added and undid before that deletion can come back with it (seen in seed 600192).
- A paragraph nobody changed on the device that kept the document gives way to another device's edit without being listed, because the deletion was made with it in view. An edit that was undone counts as no change.
- A push that fails while the server takes it is modelled as having no effect, since the push is one transaction. Lost, late and reordered requests and answers are modelled.

### What was run

- Longest run, on the submitted code: 46,400 seeds, 11.8 million steps and 4.65 million log entries, with nothing lost. It took about 11 minutes with six processes.
  - 80 steps: seeds 100000 to 113999 and 500000 to 513999.
  - 400 steps: seeds 200000 to 202999, 400000 to 402999, 410000 to 412999, 800000 to 802999, 810000 to 811999 and 900000 to 902999.
  - 2000 steps: seeds 300000 to 300399, 600000 to 600399, 700000 to 700299 and 710000 to 710299.
- Earlier long runs found bugs at a rate of about one in several thousand seeds, always around deleted records. Each was a bug that is now fixed, or a false alarm in the check. The short run in `bun run check` would have missed most of them, so run `bun scripts/combine-trial.ts <first seed> <seeds> <steps>` after any change to the rule.
- The run in `bun run check` is 150 seeds of 80 steps and takes about 2 seconds.
- Twenty deliberate breaks of the rule were each caught by a named test.
- `cd app && bun run check` passes: 4,772 tests, 0 failures. The run just before it, on the same code with the machine loaded, had one failure: "generate (memory storage) > streaming 50 KB of markup on many lines in 4-character deltas stays fast" in `app/src/generate/generate.test.ts` took 33 s. It passes alone, and this change does not touch it.
