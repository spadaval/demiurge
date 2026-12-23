---
schema: atelier.item
schema_version: 3
id: worldcrafter-x81a
title: Bring existing versions and document snapshots into the new history
status: dropped
mission: worldcrafter-cele
labels: []
priority: high
blocked_by:
- worldcrafter-psh6
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:50.378Z
---

## Goal

Everything Git checkpoints and document snapshots hold today can be moved into the new history without losing any of it. This item builds and proves the conversion. worldcrafter-0e3x switches it on.

## Done when

- [ ] A fixture made by the build that is live when this item starts has several versions, an archived one, a proposal, an adoption, a restore, named checkpoints, story trees and Trash, documents with many snapshots, a deleted document that has snapshots, and archived regenerations in open, closed and removed documents. It also has writing, a named checkpoint, a new version and a switch made after worldcrafter-psh6 landed. It is kept as test data.
- [ ] After conversion, everything matches the original by each line of the rule in decision 7, including checkpoints only the Recovery list reaches, `sync_conflict` snapshots and archived regenerations. Each version keeps its identity, name, starting moment, archive state, proposal note and adoption, and names and times of checkpoints are kept.
- [ ] Old changes join up with the ones recorded since worldcrafter-psh6 landed, in one order, with nothing repeated, using the starting points worldcrafter-psh6 noted.
- [ ] The result is built apart from the live log and joined to it in one step, only after it has been checked. Until then nothing else can see it.
- [ ] Conversion checks its own result against the originals, as decision 7 says, and records that it passed and how far the old data went then: the newest Recovery entry and snapshot. It never deletes anything.
- [ ] Stopping it at any point, running out of space, or damaging one object leaves the old data and the world as they were. Running it again finishes the job. One unreadable checkpoint doesn't cost the writer the others, and the app says which one it was.
- [ ] It uses no Git library.
- [ ] Time and peak memory for a world with 5,000 checkpoints are recorded in `docs/rebuild/history.md`, and the page stays responsive while it runs.
- [ ] `cd app && bun run check` passes.

## Scope

In: reading the old stores and writing the new one, with tests. Out: running it for real, any screen, and deleting old data.

## Report

Dropped: Sumeet approved on 2026-12-23 deleting old Git history and snapshots without converting them (decision 7 of worldcrafter-cele), so there is nothing to convert
