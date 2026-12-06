---
schema: atelier.item
schema_version: 3
id: worldcrafter-hhu0
title: Report stale manuscript text after a World Wiki entity changes
status: building
mission: worldcrafter-ux8o
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A042a70a4-a90f-4b9e-94a4-1a8359b1b7ef%3Adelegate-task%3Aab192cb9-7ca1-42d7-8fdc-fcca569af2d8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T18:31:27.001456261Z
---

## Goal

Warn the writer and Story Agent when renaming or rewriting a World Wiki entity leaves manuscript text stating its old version. `changedRef` in `app/src/story/edit-report.ts` handles `updateActor` and `updateObject` but not `updateEntity`, so the shared executor saves the edit with `warnings.stale: null` even when the existing tracer finds stale prose. This gap predates `worldcrafter-9tvf` and was reproduced during its review.

Reproduction: load the lighthouse fixture, save `doc-arrival` with the paragraph "They rounded Skerry Point beneath the beacon.", then call `executeStoryTool(storage, "updateEntity", { id: "skerry-point", name: "Eastern Reef" })`. The mutation succeeds with no stale warning. Calling `traceDependents` with the old story and that paragraph finds an in-text suspect because "Skerry Point" names the old entity.

## Done when

- [ ] `changedRef` identifies an entity whose name, kind or notes actually changed through `updateEntity`, so the existing stale-text report runs for it.
- [ ] A tool test renames an entity mentioned in a stored scene document and asserts that the mutation's stale warnings identify that scene and paragraph.
- [ ] An unchanged entity update and an update with no stale text remain quiet.
- [ ] `cd app && bun run check` passes.

## Scope

In: `app/src/story/edit-report.ts` and the relevant story tool tests. Out: folder operations, prose editing and changes to the tracing algorithm.
