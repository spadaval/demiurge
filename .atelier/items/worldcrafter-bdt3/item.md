---
schema: atelier.item
schema_version: 3
id: worldcrafter-bdt3
title: Rename Versions to Worldlines (Prime default) in UI copy and docs
status: building
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8892f929-2bcd-48c9-831f-f222283badbb%3Adelegate-task%3Aimpl-worldcrafter-bdt3-r1
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:38:57.058Z
---

## Goal

Settle the multiverse vocabulary in UI copy and docs before `worldcrafter-swgq` and `worldcrafter-6sjz` build on top of it: display **Worldlines** for world-level branches and **Prime** (sentence case) for the default `main` worldline without mutating stored `WorldVersion.name` records, keep **Named moments** (never "Snapshots"), and reserve **Version** strictly for conflicting accounts of an event (`story.versions`) and prose passage alternatives (`Version 2 of 3`).

## Ready for review

- [ ] A single UI helper `displayWorldlineName(version)` renders `"Prime"` when `version.id === MAIN && version.name === "Main"` and leaves stored `WorldVersion.name` untouched (zero storage migration on synced worlds).
- [ ] All UI checks that tested `name !== "Main"` (`app/src/app/history-control.tsx:112`, `versions-dialog.tsx:421,1031`, and any siblings) are replaced with `version.id === MAIN` / `displayWorldlineName`, and creating a new worldline named `"Prime"` or `"Main"` is refused while `main` holds the default label (keeping the rule cleanly transferable when `worldcrafter-6sjz` makes the default role movable).
- [ ] User-facing UI copy across the sidebar foot, Worldlines dialog, history/restore controls, and notices uses **Worldlines**, **Prime**, and **Named moments**.
- [ ] `docs/glossary.md`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/history.md`, and `docs/shaping/version-model.md` use **Worldlines**, **Prime**, and **Named moments** consistently, and wording notes are coordinated with `worldcrafter-swgq`, `worldcrafter-6sjz`, and `worldcrafter-9xrl` (not mutating internal IDs `main`, `WorldVersion`, `check:versions`, `worldcrafter-*` IndexedDB names, or `worldcrafter:*` localStorage/lock keys).
- [ ] `cd app && bun run check`, `bun run build`, and `bun run check:versions` pass.

## Scope

In: Non-destructive display helper, `id === MAIN` guard cleanup, UI copy & tests, and docs (`docs/glossary.md`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/history.md`, `docs/shaping/version-model.md`).
Out: Mutating stored `WorldVersion.name` in IndexedDB/sync, renaming internal IDs (`main`, `WorldVersion`, `check:versions`), moving the Worldlines selector out of its dialog (`worldcrafter-swgq`), making `Prime` a movable role (`worldcrafter-6sjz`), or syncing worldlines (`worldcrafter-9xrl`).
