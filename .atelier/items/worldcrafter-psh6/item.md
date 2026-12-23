---
schema: atelier.item
schema_version: 3
id: worldcrafter-psh6
title: Record every change to a world, with who made it and why
status: open
mission: worldcrafter-cele
labels: []
priority: high
blocked_by: []
implementers: []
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
- [ ] Changes are grouped as decision 3 says. An agent run is one change however many records it touches. Typing in one document groups into bursts.
- [ ] Only the parts that changed are stored. Editing one paragraph of a long scene stores that paragraph, not the scene.
- [ ] A property test makes a long random run of edits, deletes, undos of block order and version switches, then rebuilds the world at every recorded point and compares it with a copy taken then.
- [ ] An existing world upgrades with every record intact and starts its log from what it holds. An older tab can't write to it afterwards.
- [ ] `docs/rebuild/history.md` records the log's size for a simulated year of heavy writing beside what snapshots and Git keep for the same writing, and the time added to saving. Mission criterion 7 holds, or the figures go to Sumeet.
- [ ] A reading interface lists changes by world, document and paragraph, newest first, without loading the whole log.
- [ ] `cd app && bun run check` passes.

## Scope

In: storage, the change format, and passing who and why from every place that writes. Out: any screen, undo, converting old history, and sending the log between devices.

`architecture.md` in the mission says where recording goes and what to watch for. This item owns the format of a change.
