---
schema: atelier.item
schema_version: 3
id: worldcrafter-qmmy
title: Bring a version's changes into the version it came from, and the other way
status: building
mission: worldcrafter-mtnr
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A13b4bbbf-f627-4437-95d9-46377f5bf5b2%3Adelegate-task%3Aa3bc6582-e0a9-42bb-8964-6d20d5748f95
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T01:50:22.856Z
---

## Goal

A writer with two versions that have both moved on can bring one's changes into the other and keep what each side wrote. Today the only way to join them is **Use this version as Main**, which overwrites.

This is the mission's walking skeleton. It needs no sync and no change to what Main is. Decisions 3 and 4 say what a merge and a base are, and `architecture.md` ("The merge") has the construction that was tried and what its caller must do.

## Ready for review

- [ ] A version's changes can be brought into the version it was started from, and that version's into it. Each is one change with one Undo. A merge changes the open version, so the Versions dialog offers each direction when its target is open.
- [ ] Tests cover, in both directions: each side changed a different part; both changed the same part; one side deleted what the other left alone; one side deleted what the other edited; both added paragraphs to one document and scenes to the scene order. Each result is what `docs/rebuild/sync.md` ("Combining") says of two devices, with the version brought in as the combining device.
- [ ] Nothing is lost: after any merge in the tests, every text either side wrote since the base is in place or in a listed conflict.
- [ ] The conflicts are the records sync writes, and the screen that lists sync's clashes lists these and settles them.
- [ ] After a merge, both sides are edited and merged again, in each direction. No settled text is listed again and no older text replaces a newer one.
- [ ] Undo of a merge keeps what was written since, and puts the base back where it was. Merging again then gives the first result.
- [ ] The base follows decision 4 in three more cases, each with a test that merges again afterwards and finds every text in place or listed: an older merge undone while a newer one stands; a restore to a moment before a merge; and **Use this version as Main**, which sets the base as a merge does.
- [ ] A base is stored as `architecture.md` ("Where a base is kept") says: not as a `start`, unseen by replay, unchanged by a rebase, moved by `renameDevice`, and carried by a backup with history. Tests cover each.
- [ ] The report says what one base adds to storage on the world of `bun run measure:history`.
- [ ] Conversations follow `gainedTalk`. Model settings, requests and agent sessions are untouched.
- [ ] A merge whose result the app couldn't load is refused, and changes nothing.
- [ ] A random trial runs two versions through hundreds of edits each, moves and deletions included, then merges them, over many seeds. Every text is in place or listed and the result loads. The report gives the seeds run and how many conflicts a typical run lists. A short run is part of `bun run check`.
- [ ] A version with no stored start to merge from, as in a world from before versions were recorded, says so and isn't merged.
- [ ] `docs/rebuild/history.md` ("Versions"), `docs/glossary.md` and `PRODUCT.md` say what merging does. `docs/rebuild/history.md` no longer says "Demiurge merges no text".
- [ ] `cd app && bun run check`, `bun run build` and `bun run check:versions` pass.

## Scope

In: the merge and where its base is kept, in `app/src/undo/` and `app/src/storage/`; its two actions in `app/src/app/versions-dialog.tsx`; the trial.

Out: any change to what **Use this version as Main** does to the world, which stays until worldcrafter-6sjz; here it only sets the base. Sync of versions and of a merge's base (worldcrafter-9xrl). Merging versions that aren't parent and child. Any new screen: the actions go in the dialog that exists, by `DESIGN.md`.

`app/src/sync/combine/` is used, not changed. If the merge needs something that is private there, export it; if it needs the rule itself to change, stop and tell the lead, because sync's trials would have to run again.

worldcrafter-giw1 is changing `app/src/undo/` and the history readers. Merge `master` in before submitting.

Known, and left for later unless they lose text (findings 7 and 8 of the plan's review by Gemini): a conversation that went on in both versions is copied again by `gainedTalk` when the two are merged back and forth, and undoing a merge can leave a conflict listed whose texts now match.
