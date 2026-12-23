---
schema: atelier.item
schema_version: 3
id: worldcrafter-psh6
title: Record every change to a world, with who made it and why
status: approved
mission: worldcrafter-cele
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A08e0f173-53c1-45e5-b6b1-4f6f38943fe2%3Adelegate-task%3Aff7eceaf-daa1-4c05-a054-a84fcf62362f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:48.701Z
---

## Goal

Every saved change to a world is recorded as it happens: who made it, what asked for it, and what each part said before and after. Everything else in the mission stands on this.

It runs beside Git and snapshots, which keep working exactly as they do now.

## Done when

- [x] Every write to a world's records on memory and IndexedDB is recorded in the same transaction. If either fails, neither lands. A contract test goes through every write path the adapter has, including batches, deletes, restoring a file and switching versions.
- [x] A change names who made it: the writer, the agent, a generation, another device or the app. Agent runs, generations, proposals, bookkeeping and Talk link to their request or session. A write that names nobody is recorded as the app's.
- [x] Each transaction adds one permanent entry with its own parts. Entries group into changes as decision 3 says, so an agent run is one change however many steps and records it takes, including one that fails, is stopped or resumes. Entries from the writer that land in the middle of a run stay in their true order.
- [x] Stored requests and agent sessions are linked and never copied into the log (decision 4). A paragraph inside an AI segment has its own part, and its history continues after the segment is accepted.
- [x] Switching, restoring or adopting in the old Versions screen no longer removes requests or agent sessions, as `architecture.md` says, and a test shows a log entry's request can still be read after each.
- [x] Only the parts that changed are stored. Editing one paragraph of a long scene stores that paragraph, not the scene.
- [x] A property test makes a long random run of edits, deletes, reordered blocks and version switches, with interleaved agent runs, then rebuilds the world after every entry and compares it with a copy taken then.
- [x] A world made by the build that is live (`2d6935f1`, `DB_VERSION` 10), kept as a fixture with several versions and snapshots, upgrades with every record intact and starts its log from what it holds. So does each version the first time the log meets it, including by switching in the old Versions screen. Each starting point notes the Git head and newest snapshot it matches. An older tab can't write to it afterwards.
- [x] `docs/rebuild/history.md` records the log's size for a simulated year of heavy writing beside what snapshots and Git keep for the same writing, and the time added to saving. Mission criterion 7 holds, or the figures go to Sumeet.
- [x] Queries for later items to call list changes by world, document and paragraph, newest first, without loading the whole log.
- [x] `cd app && bun run check` passes.

## Scope

In: storage, the change format, and passing who and why from every place that writes. Out: any screen, undo, converting old history, and sending the log between devices.

`architecture.md` in the mission says where recording goes and what to watch for. This item owns the format of entries and changes.

## Report

Every saved change to a world is now recorded with who made it, what asked for it, and what each part said before and after. No screen shows it yet. Git checkpoints and snapshots work as before.

`docs/rebuild/history.md`, "The change log", describes the format, who counts as what, the queries and the costs. The code starts at `app/src/storage/change-log.ts`. A writer says who it is with `recordedAs(storage, origin)`.

### Costs

`bun run measure:history` measures these in headless Chrome over the real storage, checkpoints and snapshot rule. It writes three whole days of a heavy year and multiplies their average by 300.

| | Before | With the log |
|---|---|---|
| Kept for a year of writing | 314 MB (snapshots 69, Git 245) | 118 MB more for the log, 37% of that |
| Saving a 2,000-word scene, median | 0.5 ms | 1.4 ms |
| Saving a 10,000-word scene, median | 0.7 ms | 2.1 ms |

Criterion 7 holds. The year is extrapolated and covers writing and story edits only, with no generation or agent runs. Each version the log meets also stores one copy of its records, about 4 MB at the end of that year.

### What later sync needs from the format

1. **A permanent ID, and one record as of an entry.** `EntryRef` is `{device, seq}` and never changes. `history.recordAt(entry, collection, key)` rebuilds one record from only the entries that touched it.
2. **The version and the device.** Both are on every entry. The device is the ID sync already uses (`thisDevice()`).
3. **No order across devices.** `seq` ascends per device, and every key starts with the device. Nothing compares two devices' entries.

### What changes for the writer

- **Switching, restoring and adopting keep requests and agent sessions**, as `architecture.md` asks. Two things follow from it:
  - A story proposal that was applied stays applied after restoring an older checkpoint, so it can't be accepted a second time there. Before, the restore made it pending again.
  - A discussion restored to an earlier point could have taken in answers from the later version. It now ignores them, and its next turn starts a session of its own from the messages it has.
- **"Main has moved" ignores requests and agent sessions** (`sameWork` in `history/git.ts`). Without this, sessions kept from another version would have refused every adoption.
- An older tab can't write after the upgrade to `DB_VERSION` 11.

### Choices a reviewer may question

- Talk records are split by field. Decision 3's table would keep them whole, and then every turn would store the topic again.
- Story identity markers live among the agent records but switch with the version, because they say which record an ID means there.
- Snapshots are not recorded, and a write that changes nothing adds no entry.
- While a generation streams, one save of the document can be two transactions, the writer's part first and then the generation's. If the second fails, it is retried.

### Validation

- `cd app && bun run check` passes: 4,675 tests.
- `bun run build`, `check:first-prose` and `check:story-trees` pass in headless Chrome.
- The fixture `storage/fixtures/world-v10.json` was made by the build at `2d6935f1`.
- Not tried by hand in the app, and not tried on a real world of Sumeet's.

Tests written for this found two wrong attributions, both fixed: an edit that stops a generation was recorded as the model's, and a passage alternative shown at once was recorded as a plain switch. I also fixed a test helper in `anchored-talk.app.test.tsx` that made `topics.app.test.tsx` fail when it ran afterwards; it failed the same way before this change.

### After review round 1

The recorded review set one condition. A second reviewer opened the same round and Atelier could not record its review, so its four findings are answered here. Four of the five points held.

- **Adoption recorded as a restore (the condition, `1-woje.1`): held, fixed.** `publish` now carries what the writer did, and the labels are `switchVersion`, `restoreVersion`, `adoptVersion` and `restoreActivity`. The last is for restoring an Activity entry, which had also passed as a restore or a switch.
- **Annotation changes missing from a document's history after a restore: held, fixed.** A test restores a checkpoint where only annotations differ, including one that exists on one side only.
- **Bookkeeping links to a session that is never stored: did not hold.** Applying a suggestion saves a receipt, `<approval ID>/applied`, in `agentRecords` with the approval's ID as its `sessionId`, in the same transaction as the change (`bookkeeping-approval.ts`). The receipt holds the suggestion and what it was applied to, so the link stays, and a test follows it. The model conversation that led to the suggestion is not stored, as before.
- **Memory `recordAt` answers for an entry past the end of the log: held, fixed.** The shared contract covers it.
- **A second transaction when a generation has nothing new to save: held, fixed.** A test counts the saves.

`brokenLinks` in `app/src/test/change-log.ts` lists links that lead to nothing. It runs after every test of generation, writing drafts, agent runs, Talk and story trees, and in the proposal and bookkeeping tests. It found no broken link in the app. The one it found was a made-up session ID in a Talk test.

Each new test except the bookkeeping one fails on the code before its fix. `cd app && bun run check` passes: 4,677 tests.

The recorded review also deferred two findings, which I left: a switch can bring back a request or session deleted here, and a retried split save writes the writer's part again.

### Responses

- 1-woje.1: fixed in 40d435648b4433ed3c2e1935eec96bc8ba1d0c26
