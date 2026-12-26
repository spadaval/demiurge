---
schema: atelier.item
schema_version: 3
id: worldcrafter-dgc0
title: Fix pre-existing combine-trial seed 986 failure on editScene, deleteScene, restore and sync
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T03:18:24.047Z
---

## Goal

Pre-existing sync combine failure discovered during `worldcrafter-jpmc`: default `bun scripts/combine-trial.ts` fails at seed 986 (120 steps), reproducing identically on untouched `ae7277b9` (before Schema v2 changes). Its minimal replay involves only `editScene`, `deleteScene`, `restore`, and `sync`. Fix the underlying combine invariant so seed 986 and the default `combine-trial.ts` sweep pass cleanly.

## Ready for review

- [ ] Reproduce and diagnose seed 986 (`bun scripts/combine-trial.ts` 120 steps, minimal replay over `editScene`, `deleteScene`, `restore`, `sync`).
- [ ] Fix the underlying sync combine bug in `app/src/sync/combine/` with a deterministic unit test covering the minimal replay.
- [ ] Default `bun scripts/combine-trial.ts` (including seed 986) and `cd app && bun run check` pass.

## Scope

In: Root-cause fix in `app/src/sync/combine/`, deterministic regression test, and `combine-trial.ts` verification.
Out: Schema v2 records (`worldcrafter-jpmc`) or unrelated sync features.
