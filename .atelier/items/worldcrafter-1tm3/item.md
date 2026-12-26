---
schema: atelier.item
schema_version: 3
id: worldcrafter-1tm3
title: Add EraConfig, fractal Event parentEventId, registrations, sync cycle rule and write support
status: approved
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-4c92
implementers:
- thread:delegated-task:command%3Amcp%3Ad4097e13-00f7-48a0-a68a-e8d92d50969a%3Adelegate-task%3Aimpl-worldcrafter-1tm3-r1
- mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:38:59.450Z
---

## Goal

Walking skeleton for structured time: add singleton `EraConfig` and optional fractal `TimeEvent.parentEventId` cleanly through storage, chronology, sync, undo, Trash, `removeEvent`, and `write`—starting strictly after `worldcrafter-4c92` so the pre-change eval baseline is captured first.

See mission [architecture.md](../../missions/worldcrafter-4jvf/architecture.md) §§1, 2.1, and 3 for exact types, deterministic sync cycle-breaking, and cross-build compatibility boundary.

Owes mission criteria 4 and 8:
- Add singleton `EraConfig` (`{ eras: Era[] }`) with a pure parse/format layer over existing numeric `Position.start` / `Position.end` (zero migration of stored positions).
- Add optional `parentEventId?: EventId` on `TimeEvent` (`app/src/time/timeline.ts`): local commands reject invalid/cyclic parents (`eventWithin`), `removeEvent` reparents children to the removed event's parent (or root), and chronology compiles valid `parentEventId` edges as implicit `during` containment while preserving explicit `during` constraints for overlapping spans.
- Implement deterministic sync cycle-breaking & missing-parent tolerance (`resolveEventHierarchy`): `storyFromJson`/`storyFromRecords` never refuse a world with a synced cycle (`A→B` + `B→A`) or dangling parent; cycles break deterministically at the lexicographically largest `EventId` (surfacing a non-blocking `TimelineProblem`), and missing parents act as roots. Test both merge orders, concurrent delete vs reparent, and Undo after sync.
- Register `eraConfig` and `parentEventId` across all applicable points of the 9-point checklist (`story.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts`, `sync/combine/merge.ts`, `trash.ts`, `commands.ts`, read/query/render/inspect, and `write`).
- Extend `app/scripts/sync-builds-trial.ts` to verify BOTH cross-build paths: (a) an old build (`405ec020`) and this build interoperate both ways while no `eraConfig`/`parentEventId` is written, and (b) once this build writes `eraConfig` or `parentEventId`, the old build fails closed cleanly with the reload prompt without corrupting server data and reopens cleanly on the updated build.

## Ready for review

- [x] Singleton `EraConfig` (`StoryRecordKind`: `"eraConfig"`, key `"eraConfig"`, `{ eras: readonly Era[] }` with `id`, `label`, `name`, `direction: "backward" | "forward"`, `epoch`, optional `present`) is stored and parsed with pure parse/format helpers over existing numeric `Position.start` / `Position.end` (zero position migration), verified by round-trip unit tests covering backward/forward eras and custom epochs.
- [x] Optional `parentEventId?: EventId` is added to `TimeEvent` (`app/src/time/timeline.ts`): local commands reject invalid or cyclic parents (`eventWithin`), `removeEvent` reparents children to the removed event's parent (or root), and chronology compiles valid `parentEventId` edges as implicit `during` containment while preserving explicit `during` constraints for overlapping spans.
- [x] Deterministic sync cycle-breaking & missing-parent tolerance (`resolveEventHierarchy`): `storyFromJson`/`storyFromRecords` never refuse a world with a synced cycle (`A→B` + `B→A`) or dangling `parentEventId`; cycles break deterministically at the lexicographically largest `EventId` (emitting a non-blocking `TimelineProblem`), and missing parents act as roots. Unit tests cover both merge orders (`A→B` then `B→A` and reverse), concurrent delete vs reparent, and Undo after sync.
- [x] `eraConfig` and `parentEventId` are registered across every applicable point of the 9-point checklist: `story.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts` (`KINDS`, explicitly tested), `sync/combine/merge.ts` (`TOGETHER`), `trash.ts` (`activeStory`), `commands.ts` (`removeEvent`), read/query/render/inspect (`render.ts`, `queries.ts`, `inspect.ts`, `edit-report.ts`), and Co-author `write` (`write-schema.ts`, `write.ts`, `co-author-tools.ts`). Untouched worlds write neither `eraConfig` nor `parentEventId`.
- [x] Extended `app/scripts/sync-builds-trial.ts` proves both cross-build paths against `405ec020`: (a) two-way interop when neither `eraConfig` nor `parentEventId` is written, and (b) clean fail-closed reload boundary on `405ec020` once `eraConfig` or `parentEventId` is written, without corrupting server data and reopening cleanly on the updated build.
- [x] `cd app && bun run check`, `bun run build`, and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: `EraConfig`, `TimeEvent.parentEventId`, chronology containment, `resolveEventHierarchy` sync cycle-breaking, all registrations, `write`/`read` support, and extended cross-build sync trial.
Out: Timeline UI (`worldcrafter-8kq9`), Event Editor UI (`worldcrafter-syza`), Entity Dossier (`worldcrafter-31xw`), and Schema v2 records (`worldcrafter-jpmc`).

## Report

An event can now be part of another, and a world can name its eras, so the
timeline, event editor and dossier items can start. A world that uses neither
stores nothing new and goes on syncing with builds at `405ec020`.

### What was built

- **Eras** (`app/src/story/eras.ts`): "14 BT" is read into a plain position and
  written back. No stored position changes. A forward year N is
  `[epoch + N, epoch + N + 1)` and a backward one `[epoch - N, epoch - N + 1)`.
  A date in an era that would not read back the same is written as the plain
  year instead.
- **Nesting** (`app/src/time/hierarchy.ts`): `resolveEventHierarchy` opens a loop
  at its largest event ID and treats a missing parent as none. It works when the
  story is read and rewrites nothing, so undoing a deletion nests the parts again.
  Chronology reports a loop as an `event_cycle` that stops nothing.
- **Commands**: `setEventParent` and `setEraConfig`, also in the story CLI.
  `removeEvent` moves parts up to what the removed event was part of.
- **Co-author**: `write` takes `world.eras`, an event's `parent` and era dates in
  `when`. `read` gives back the same words.
- **Trial**: `sync-builds-trial.ts` ends with the boundary, once for each field.
  `--boundary` runs only that, in about 25 seconds.

### Choices a reviewer may want to question

- Eras apply only where the world counts years. Nothing in the app sets another
  unit, but the lighthouse fixture counts days, so there they are stored and not
  shown.
- `TOGETHER` in `sync/combine/merge.ts` needed a comment and no entry. The eras
  are one field, and `parentEventId` goes with no other field. When two devices
  both change the eras, one list stays whole and the other is listed.
- `trash.ts` and `co-author-tools.ts` needed no code: `activeStory` passes both
  fields through, and the tool takes its schema from `write-schema.ts`. Tests
  cover both.
- The prompt budget test went from 6,500 to 6,700 tokens. The prompt and tools
  are at about 6,650, from about 6,420 before. `worldcrafter-kv1y` trims them.
- The timeline's margin still shows the plain year. That page is
  `worldcrafter-8kq9`.
- The trial expected messages sent by the other build to name no page. `405ec020`
  already names the open one, so the expectation now depends on the build.

### Checks

- Types, lint and all tests pass, run as `bun run check:fast`, which is
  `bun run check`'s three steps side by side. `bun run build` passes.
- `bun scripts/sync-builds-trial.ts` against a build of `405ec020` passes, both
  halves. After either field is written, the old build says "Another device uses
  a newer Demiurge. Reload this page to update, and sync goes on. Nothing here
  was changed." It took nothing in and kept what was typed in it. The server's
  records, read by a new browser before and after, were the same. Reloaded with
  this build, the same browser profile synced and had everything.
- `bun scripts/check-private-terms.ts --range master..HEAD` exits 0 but **was
  skipped**: this machine has no `~/.config/demiurge/private-terms.txt`. The new
  tests use invented names.
- Not run: the long `combine-trial.ts` seeds, because only a comment changed in
  `sync/combine/`, and a new device on the old build joining a world that already
  has one of the fields.

*Lead takeover note:* Mission lead took over after conditional approval (`1-aqco`) solely to apply the two small fixes in `eras.ts` (longest-match era parsing and `present` validation) with tests, record responses `1-aqco.1` and `1-aqco.2`, and merge.

### Responses

- 1-aqco.1: fixed in ddcc87315056d9bbf86316dbcd257d4c9fdd88cb
- 1-aqco.2: fixed in 6e7ae53de591210c3d5e3f49a2ee21b8a644dabd
