---
schema: atelier.item
schema_version: 3
id: worldcrafter-psh6
title: Record every change to a world, with who made it and why
status: building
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

- [ ] Every write to a world's records on memory and IndexedDB is recorded in the same transaction. If either fails, neither lands. A contract test goes through every write path the adapter has, including batches, deletes, restoring a file and switching versions.
- [ ] A change names who made it: the writer, the agent, a generation, another device or the app. Agent runs, generations, proposals, bookkeeping and Talk link to their request or session. A write that names nobody is recorded as the app's.
- [ ] Each transaction adds one permanent entry with its own parts. Entries group into changes as decision 3 says, so an agent run is one change however many steps and records it takes, including one that fails, is stopped or resumes. Entries from the writer that land in the middle of a run stay in their true order.
- [ ] Stored requests and agent sessions are linked and never copied into the log (decision 4). A paragraph inside an AI segment has its own part, and its history continues after the segment is accepted.
- [ ] Switching, restoring or adopting in the old Versions screen no longer removes requests or agent sessions, as `architecture.md` says, and a test shows a log entry's request can still be read after each.
- [ ] Only the parts that changed are stored. Editing one paragraph of a long scene stores that paragraph, not the scene.
- [ ] A property test makes a long random run of edits, deletes, reordered blocks and version switches, with interleaved agent runs, then rebuilds the world after every entry and compares it with a copy taken then.
- [ ] A world made by the build that is live (`2d6935f1`, `DB_VERSION` 10), kept as a fixture with several versions and snapshots, upgrades with every record intact and starts its log from what it holds. So does each version the first time the log meets it, including by switching in the old Versions screen. Each starting point notes the Git head and newest snapshot it matches. An older tab can't write to it afterwards.
- [ ] `docs/rebuild/history.md` records the log's size for a simulated year of heavy writing beside what snapshots and Git keep for the same writing, and the time added to saving. Mission criterion 7 holds, or the figures go to Sumeet.
- [ ] Queries for later items to call list changes by world, document and paragraph, newest first, without loading the whole log.
- [ ] `cd app && bun run check` passes.

## Scope

In: storage, the change format, and passing who and why from every place that writes. Out: any screen, undo, converting old history, and sending the log between devices.

`architecture.md` in the mission says where recording goes and what to watch for. This item owns the format of entries and changes.
