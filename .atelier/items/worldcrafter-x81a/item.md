---
schema: atelier.item
schema_version: 3
id: worldcrafter-x81a
title: Bring existing versions and document snapshots into the new history
status: open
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

- [ ] A fixture made by today's build has several versions, an archived one, a proposal, an adoption, a restore, named checkpoints, story trees and Trash, documents with many snapshots, and a deleted document that has snapshots. It is kept as test data.
- [ ] After conversion, every checkpoint of every version and every snapshot reads back identical to the original, and names, times, archive states and proposal notes are kept.
- [ ] Old changes join up with the ones recorded since worldcrafter-psh6 landed, in one order, with nothing repeated.
- [ ] Conversion checks its own result against the originals, as decision 7 says, and records that it passed. It never deletes anything.
- [ ] Stopping it at any point, running out of space, or damaging one object leaves the old data and the world as they were. Running it again finishes the job. One unreadable checkpoint doesn't cost the writer the others, and the app says which one it was.
- [ ] It uses no Git library.
- [ ] Time and peak memory for a world with 5,000 checkpoints are recorded in `docs/rebuild/history.md`, and the page stays responsive while it runs.
- [ ] `cd app && bun run check` passes.

## Scope

In: reading the old stores and writing the new one, with tests. Out: running it for real, any screen, and deleting old data.
