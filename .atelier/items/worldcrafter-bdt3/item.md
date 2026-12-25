---
schema: atelier.item
schema_version: 3
id: worldcrafter-bdt3
title: Rename Versions to Worldlines (Prime default) in UI copy and docs
status: open
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:38:57.058Z
---

## Goal

Settle the multiverse vocabulary in UI copy and docs before `worldcrafter-swgq` and `worldcrafter-6sjz` build on top of it: rename world-level **Versions** to **Worldlines** and the default worldline **Main** to **Prime**, keep **Named moments** (never "Snapshots"), and reserve **Version** exclusively for conflicting accounts of an event (`story.versions`) and prose passage alternatives (`Version 2 of 3`).

## Ready for review

- [ ] `docs/glossary.md`, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/history.md` define and use **Worldlines**, **Prime**, and **Named moments** consistently (no "Snapshots" introduced, and story-model `Version` / passage alternatives remain clearly distinct).
- [ ] User-facing UI copy across the sidebar foot, Versions/Worldlines dialog, history/restore controls, and notices displays **Worldlines** and **Prime** instead of **Versions** and **Main**.
- [ ] Internal identifiers (`main` version ID, `WorldVersion` type, `check:versions` script, `worldcrafter-*` IndexedDB names, `worldcrafter:*` localStorage/lock keys) are completely unchanged, verified by existing storage/version tests.
- [ ] `cd app && bun run check`, `bun run build`, and `bun run check:versions` pass.

## Scope

In: UI copy, tests asserting that UI copy, and docs (`docs/glossary.md`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/history.md`).
Out: Renaming internal code/storage IDs (`main`, `WorldVersion`, `check:versions`), moving the Worldlines selector out of its dialog (`worldcrafter-swgq`), moving the `Prime` role (`worldcrafter-6sjz`), or syncing worldlines (`worldcrafter-9xrl`).
