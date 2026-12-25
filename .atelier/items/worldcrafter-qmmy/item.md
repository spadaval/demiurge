---
schema: atelier.item
schema_version: 3
id: worldcrafter-qmmy
title: Bring a version's changes into the version it came from, and the other way
status: open
mission: worldcrafter-mtnr
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T01:50:22.856Z
---

## Goal

A writer with two versions that have both moved on can bring one's changes into the other and keep what each side wrote. Today the only way to join them is **Use this version as Main**, which overwrites.

This is the mission's walking skeleton. It needs no sync and no change to what Main is. Decisions 3 and 4 say what a merge and a base are, and `architecture.md` ("The merge") has the construction that was tried and what its caller must do.

## Ready for review

- [ ] A version's changes can be brought into the version it was started from, and that version's into it. Each is one change with one Undo, and the Versions dialog offers both.
- [ ] Tests cover, in both directions: each side changed a different part; both changed the same part; one side deleted what the other left alone; one side deleted what the other edited; both added paragraphs to one document and scenes to the scene order. Each result is what `docs/rebuild/sync.md` ("Combining") says of two devices, with the version brought in as the combining device.
- [ ] Nothing is lost: after any merge in the tests, every text either side wrote since the base is in place or in a listed conflict.
- [ ] The conflicts are the records sync writes, and the screen that lists sync's clashes lists these and settles them.
- [ ] After a merge, both sides are edited and merged again, in each direction. No settled text is listed again and no older text replaces a newer one.
- [ ] Undo of a merge keeps what was written since, and puts the base back where it was. Merging again then gives the first result.
- [ ] Conversations follow `gainedTalk`. Model settings, requests and agent sessions are untouched.
- [ ] A merge whose result the app couldn't load is refused, and changes nothing.
- [ ] A random trial runs two versions through hundreds of edits each, moves and deletions included, then merges them, over many seeds. Every text is in place or listed and the result loads. The report gives the seeds run and how many conflicts a typical run lists. A short run is part of `bun run check`.
- [ ] A version with no stored start to merge from, as in a world from before versions were recorded, says so and isn't merged.
- [ ] `docs/rebuild/history.md` ("Versions"), `docs/glossary.md` and `PRODUCT.md` say what merging does. `docs/rebuild/history.md` no longer says "Demiurge merges no text".
- [ ] `cd app && bun run check`, `bun run build` and `bun run check:versions` pass.

## Scope

In: the merge and where its base is kept, in `app/src/undo/` and `app/src/storage/`; its two actions in `app/src/app/versions-dialog.tsx`; the trial.

Out: **Use this version as Main**, which stays as it is until worldcrafter-6sjz. Sync of versions and of a merge's base (worldcrafter-9xrl). Merging versions that aren't parent and child. Any new screen: the actions go in the dialog that exists, by `DESIGN.md`.

`app/src/sync/combine/` is used, not changed. If the merge needs something that is private there, export it; if it needs the rule itself to change, stop and tell the lead, because sync's trials would have to run again.

worldcrafter-giw1 is changing `app/src/undo/` and the history readers. Merge `master` in before submitting.
