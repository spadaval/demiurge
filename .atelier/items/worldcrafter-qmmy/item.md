---
schema: atelier.item
schema_version: 3
id: worldcrafter-qmmy
title: Bring a version's changes into the version it came from, and the other way
status: changes_requested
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

- [x] A version's changes can be brought into the version it was started from, and that version's into it. Each is one change with one Undo. A merge changes the open version, so the Versions dialog offers each direction when its target is open.
- [x] Tests cover, in both directions: each side changed a different part; both changed the same part; one side deleted what the other left alone; one side deleted what the other edited; both added paragraphs to one document and scenes to the scene order. Each result is what `docs/rebuild/sync.md` ("Combining") says of two devices, with the version brought in as the combining device.
- [x] Nothing is lost: after any merge in the tests, every text either side wrote since the base is in place or in a listed conflict.
- [x] The conflicts are the records sync writes, and the screen that lists sync's clashes lists these and settles them.
- [x] After a merge, both sides are edited and merged again, in each direction. No settled text is listed again and no older text replaces a newer one.
- [x] Undo of a merge keeps what was written since, and puts the base back where it was. Merging again then gives the first result.
- [x] The base follows decision 4 in three more cases, each with a test that merges again afterwards and finds every text in place or listed: an older merge undone while a newer one stands; a restore to a moment before a merge; and **Use this version as Main**, which sets the base as a merge does.
- [x] A base is stored as `architecture.md` ("Where a base is kept") says: not as a `start`, unseen by replay, unchanged by a rebase, moved by `renameDevice`, and carried by a backup with history. Tests cover each.
- [x] The report says what one base adds to storage on the world of `bun run measure:history`.
- [x] Conversations follow `gainedTalk`. Model settings, requests and agent sessions are untouched.
- [x] A merge whose result the app couldn't load is refused, and changes nothing.
- [x] A random trial runs two versions through hundreds of edits each, moves and deletions included, then merges them, over many seeds. Every text is in place or listed and the result loads. The report gives the seeds run and how many conflicts a typical run lists. A short run is part of `bun run check`.
- [x] A version with no stored start to merge from, as in a world from before versions were recorded, says so and isn't merged.
- [x] `docs/rebuild/history.md` ("Versions"), `docs/glossary.md` and `PRODUCT.md` say what merging does. `docs/rebuild/history.md` no longer says "Demiurge merges no text".
- [x] `cd app && bun run check`, `bun run build` and `bun run check:versions` pass.

## Scope

In: the merge and where its base is kept, in `app/src/undo/` and `app/src/storage/`; its two actions in `app/src/app/versions-dialog.tsx`; the trial.

Out: any change to what **Use this version as Main** does to the world, which stays until worldcrafter-6sjz; here it only sets the base. Sync of versions and of a merge's base (worldcrafter-9xrl). Merging versions that aren't parent and child. Any new screen: the actions go in the dialog that exists, by `DESIGN.md`.

`app/src/sync/combine/` is used, not changed. If the merge needs something that is private there, export it; if it needs the rule itself to change, stop and tell the lead, because sync's trials would have to run again.

worldcrafter-giw1 is changing `app/src/undo/` and the history readers. Merge `master` in before submitting.

Known, and left for later unless they lose text (findings 7 and 8 of the plan's review by Gemini): a conversation that went on in both versions is copied again by `gainedTalk` when the two are merged back and forth, and undoing a merge can leave a conflict listed whose texts now match.

## Report

A writer can now bring one version's changes into the version it was started from, or the other way, and keep what both wrote. In Versions, choose the other version and press **Bring its changes in…**. It is one change with one Undo. Where both changed the same text, the text brought in goes in place and the other is listed under Settings, Worlds, where sync's conflicts are. That list now also shows in a world that doesn't sync.

The merge is `app/src/undo/merge.ts`. Nothing in `app/src/sync/combine/` changed except that `trial-checks.ts` exports `textsIn`.

### Where this goes further than decision 4

The trial found three ways to lose a text or hide a conflict. Each is fixed and has a test.

- **A dropped base stays in the list, marked `dropped`.** Only its state is deleted. A merge can be undone after its base was already dropped, and the bases made since then have to go too. Without the entry nothing said which ones those were, and a text was lost.
- **After Use this version as Main, the base is what Main then says,** not the version's own state. Main doesn't take everything from the version: its conflicts and some kept passage alternatives stay behind. With the version's state as the base, those looked deleted by Main, and the next merge lost them.
- **A listed text is named after the merge that listed it,** not after the base. Otherwise, after an undo and a second merge, a conflict could look as if it had already been settled.

worldcrafter-9xrl syncs the list, so it has to carry the `dropped` entries too.

### After the first review

A second reader found that redoing a restore could lose a text from both versions, unlisted. It reproduced as described, and looking for the cause turned up more cases. Each has a test that failed before its fix.

- **A base outlived the text it counted on.** A base counts only while the version still holds what the merge brought. Undoing or redoing a restore, or Use as Main, can take that away, and only the undo of a merge dropped bases. Now undoing or redoing any whole-world change drops the bases from that change on (`undoChange`, `withoutBases`).
- **The same with the merge the other way.** Restore Main, undo that, merge Main into the version, redo the restore: that base is not into Main, so dropping only bases into Main would have kept it, and the text was lost. Four of the eight cases tested are of this kind, and one needs no redo of a restore. Once a merge into a version was taken back, bases the other way are dropped as well.
- **A restore that closes a passage** lost the alternative texts another version had written for it, since an older merge had brought them. It now drops every base into the version.
- **Use as Main** left conflicts out of its base, so one dismissed and then opened again in the version was dismissed once more. Their base now stays what it was.

**Why the trial missed them:** it took every text that an undo or restore removed for one the writer had cut. It now knows which side put each text there, and what was cut at the moment a side goes back to. With the first rule put back it fails at seed 1, and with only bases into Main dropped it fails at seed 198.

**From the review:** finding 1 is fixed. A backup has file version 9 whenever a version lists a merge, undone or not. Finding 2 stays deferred. This fix doesn't make it matter: an entry-less base has a `seq` one too high, so it is only ever dropped too early, which loses nothing.

**For worldcrafter-9xrl and worldcrafter-giw1:** the rule compares `seq`s of this device's own log. Once `undoChange` can undo another device's restore, that restore's `seq` can't be compared, and all bases into the version have to go.

### What was run

On the final code, all with nothing lost:

| Trial | Seeds | Steps |
|---|---|---|
| Rule | 1 to 500 | 900 |
| Rule | 80001 to 80060 | 2,600 |
| Rule, deletions | 81001 to 81500 | 900 |
| IndexedDB | 601 to 604 | 500 |
| IndexedDB, deletions | 701 to 703 | 500 |
| IndexedDB, mostly restores, undos and passages | 1 to 17 and 1001 to 1016 | 300 |

IndexedDB seeds 401 to 410 and 501 to 510 were clean too, before the last fix to Use as Main. The runs below are from before the first review, with the weaker check.

| Trial | Seeds | Steps | Edits a run | Result |
|---|---|---|---|---|
| Rule, deletions | 20001 to 20300 | 900 | 155 | nothing lost |
| Rule | 30001 to 30060 | 2,600 | 725 | nothing lost |
| Rule | 1 to 400 | 2,600 | 695, about 350 a side | nothing lost |
| Rule, deletions | 2001 to 3000 | 900 | | nothing lost |
| Rule | 10001 to 10700 | 900 | | nothing lost |
| IndexedDB | 1 to 8 | 500 | 97 to 209 | nothing lost |
| IndexedDB, deletions | 101 to 108 | 500 | 88 to 132 | nothing lost |

Edits include moves and deletions; a run marked "deletions" does little else than delete what the other version writes in. The first 70% or so of a run is written before the versions first meet. After that they merge many times in both directions, take merges back, restore, and use the version as Main. The rule runs model storage in memory. The IndexedDB runs go through the app's own storage, undo and restore, and also change the device ID.

**Conflicts in a typical run:** the first merge leaves a median of 6 open, after roughly 250 edits a side. The 90th percentile is 14 and the most was 21, over seeds 1 to 400 at 2,600 steps.

While writing the trial I also relaxed its check six times (seeds 22, 47, 290, 304, 2040 and 2719), because it was stricter than the rule in `sync.md`. The reviewer should look at those allowances in `app/src/undo/merge-trial.ts`, since a wrong one would hide a loss. The new check has two more allowances: a text the writer took from a conflict counts as theirs to take away again, and the first known limit below.

**Checks:**

- The type check, Biome and all 5,848 tests pass. I ran the three parts of `bun run check` separately, with the tests in two shards, because of this machine's limits. `check` includes a short run of the trial.
- `bun run build` passes.
- `bun run check:versions` passes at 320, 860 and 1400 px. It now also merges Main into the open version and undoes it. I looked at the question at all three widths and at the result at 1400 px.

**Cost:** one base adds 3.7 MB at day 290 of the `measure:history` world, whose log is 117.7 MB for the year. Every base that counts is kept, because undoing the last merge needs the one before, so ten merges at that size keep 37 MB. Nothing thins them yet.

**Time:** bringing 5,000 changes into another version took 705 ms. `check:versions` fails above 3 seconds for this, while the other actions keep their limit of 1 second.

### Known limits

- A text that was dismissed, merged, and then listed again by undoing that is dismissed once more by the next merge if a restore or an undo dropped the base in between. The trial found it (IndexedDB, restore-heavy). The writer had dismissed the text once, and History has it, so I left it. A fix would have to keep a base for the conflicts apart from the rest.
- Taking a listed text and then restoring to before that doesn't list it again, as `sync.md` says of restores. The next merge brings that to the other version.
- Undoing a merge or a restore can also drop the base of another version merged into the same one since. Its next merge may list some texts again.
- A backup with history has file version 9 once two versions have been merged, and older builds refuse it. Without a merge it stays at 8, which the build before this one still reads.
- Doing an undone merge again doesn't bring its base back. The next merge can list a text a second time, but loses none.
- As the item says: a conversation that went on in both versions is copied again when they are merged back and forth, and undoing a merge can leave a conflict listed whose texts now match.
