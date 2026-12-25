---
schema: atelier.item
schema_version: 3
id: worldcrafter-qmmy
title: Bring a version's changes into the version it came from, and the other way
status: approved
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

The merge is `app/src/undo/merge.ts`. In `app/src/sync/combine/` nothing changed except that `trial-checks.ts` exports `textsIn` and `merge.ts` exports `partsOfUnit`.

### Since the fourth review

Its one condition was real, and reproduced on IndexedDB as described. Undoing a restore could lose a text that the writer had taken from the list. The restore had removed the text's page, and a merge then brought the page back with the other version's words. `endsAgain` in `undo/undo.ts` took `gone` for settled, but a `gone` text is listed as soon as its page is back. It now counts as open. The test for the review's steps in `merge.test.ts` failed before the fix (`fae39354`).

After it, 724 more runs of the trial lost nothing, in about four minutes:

| Trial | Seeds | Steps |
|---|---|---|
| Rule | 1910001 to 1910141 | 900 |
| Rule, dismissals | 1900001 to 1900168 | 900 |
| Rule, dismissals | 1930001 to 1930020 | 2,600 |
| Rule, restores | 1940001 to 1940153 | 900 |
| Rule, deletions | 1950001 to 1950216 | 900 |
| IndexedDB, restores | 1920001 to 1920010 | 300 |
| IndexedDB, dismissals | 1960001 to 1960013 | 300 |
| IndexedDB, deletions | 1970001 to 1970003 | 500 |

The type check, Biome and all 6,075 tests pass. The browser checks under "What was run" are from before this fix and weren't run again.

### Since the third review

All of its cases reproduced on real storage, and so did the two from the second reader. Each fix has a test that failed before it.

- **Finding 3: no change that puts an older or another state in place loses a text whose only other record is a dismissed listing.** `listAgain` in `undo/undo.ts` lists it again. Every path that isn't an ordinary edit calls it: undoing or redoing such a change, restoring the world, a document or a paragraph, putting back a text, and Use as Main. The review named the restores; Use as Main and restoring one paragraph lost text the same way.
- **Finding 4: the agreed base keeps a passage's alternatives only with the passage** (`undo/agreed.ts`).
- **Finding 6: fields that mean nothing apart,** as a scene's book and chapter, count as one part there.
- **A version started from a past moment** begins with its start in doubt if its source has gone back since that moment.
- **Another device's restore that arrives by sync** puts the open version's bases in doubt (`reachOfReceived` in `undo/bases.ts`). They stay sure only if all that arrived is ordinary edits, undone edits and merges.
- **The limit accepted last round is closed.** An undone dismissal could lose to the other version's after Use as Main. The tighter trial met it again at seed 1060181, so the base Use as Main sets now also names the listed texts that both versions had settled (`withSettledByBoth`). This isn't the change to `withSettled` that was turned down: that one is not in the branch.
- **A text dismissed because its paragraph was gone** counts as listed in a version that has the paragraph. With a base in doubt the merge had taken it for settled (seed 1210046).
- **An undo ends a listing again only if its text is back in place** (`endsAgain` in `undo/undo.ts`). Undoing a merge could take a text off the list though its paragraph had been written over since (seed 1310618). Redoing "take this text" did the same, with no merge involved.

The model in the trial and the app now treat Use as Main alike: the pair's earlier bases stay as they are, and it sets a new sure one.

### Since the second review

- **One function decides which bases are in doubt:** `doubtBases` in `undo/bases.ts`. Every change that isn't an ordinary edit asks it, for every pair the version is in, and doubt is the default. A new label that puts an older state back has to be named there or it doesn't compile.
- **A base in doubt keeps its state,** and the merge uses only what the newest sure base and all those in doubt after it say alike. Nothing is deleted on the word of a base in doubt.
- **A version's own start can be in doubt,** as when Main goes back to before the version was started. If no sure base was set since, no part has a base.

### Where the rule needed more than decision 4 says

- **Lists.** The order of paragraphs, scenes, beats and alternatives agrees on the items that all the bases have and say alike, in the oldest base's order. A scene the bases differ on has no place in the agreed scene order.
- **Records that can't be compared part by part** are left out of the base unless all bases say the same.
- **Listed texts.** When one version settled a text and the other still lists it, it stays listed unless every base says the same of it (`5d351b1b`).
- **States are never deleted.** A later change can put the newest base in doubt, and then the ones before it are compared again.
- **After Use this version as Main, the base is what Main then says,** without conflict records. Those stay as the bases before had them, with the texts that both had settled by then.
- **A listed text is named after the merge that listed it,** not after the base.

### Done when: one line reads differently now

"Merging again then gives the first result" holds for what is in place. Undoing a merge puts its base in doubt, so merging again also lists the text it writes over.

### The trial

`undo/merge-trial.ts` runs three versions, each started from the one before. Half the runs start them late, so a restore can go past a start, and about half of those start from a past moment.

It was too lenient, as the review said (finding 5 and the blind spot of finding 3):

- Dismissing a listed copy of a text that is in place no longer excuses losing the text in place.
- Deleting a record excuses only the texts it had then, not what the other version wrote in it afterwards.
- A passage that one version keeps has to keep all its alternatives.
- A new mix, `dismissals`, makes the review's steps common. Without it, 390 runs of the tighter trial met none of them.

Once it was tighter it also reported losses that weren't any. These were errors in the trial, and are fixed:

- Two versions' writers can each dismiss the same text (1310264).
- A writer can take a text from the list and then write over it, and a merge passes on both (1210212, 1450107).
- The same words can be listed twice, and each version can settle one of the two (1310404).
- A restore leaves a passage's alternatives as they were edited since, so what the writer replaced there stays replaced (1640007 on IndexedDB).

**What it lets through.** All three are about listed texts, and none excuses a text that was in place.

| Allowance | Only when | Found at |
|---|---|---|
| A text in neither version is listed, and not in place | One version took it from the list and deleted the place, and the other still has the place | 310127 |
| A text in neither version comes back | A version went back, and the agreed base has the text | 210204, 210564, 210635 |
| A listed text goes off the list | The same words were listed more than once in the base, and since then each version settled a copy the other still lists | 1310404 |

The two allowances for a listed text that went off the list, which the last Report had, are gone.

**It still catches wrong rules.** With `restores` it fails when only the older base is used (seed 2), only the newest (1), none is ever in doubt (1), only the started version's pair is doubted (1), a closed passage is ignored (3), or a start is never in doubt (2). With `dismissals` it fails when nothing is listed again (800035) or a past start counts as sure (582).

**What it doesn't see:** sync isn't in it, so the case of another device's restore has only its own test. Random steps don't reach findings 4 and 6 either; each has a test.

### What was run

On the final code, nothing was lost:

| Trial | Seeds | Steps |
|---|---|---|
| Rule | 1710001 to 1710252 | 900 |
| Rule, deletions | 1700001 to 1700398, 1800001 to 1800397 | 900 |
| Rule, restores | 1720001 to 1720230 | 900 |
| Rule, dismissals | 1810001 to 1810251 | 900 |
| Rule | 1820001 to 1820054 | 2,600 |
| Rule, restores | 1740001 to 1740027 | 2,600 |
| Rule, dismissals | 1830001 to 1830030 | 2,600 |
| IndexedDB, deletions | 1730001 to 1730007 | 500 |
| IndexedDB, restores | 1640001 to 1640018, 1750001 to 1750019 | 300 |
| IndexedDB, dismissals | 1850001 to 1850019 | 300 |

That is 1,702 runs in about 10 minutes, two at a time, at `9f39436b`. Merging `master` with the sidebar came after, and changed nothing in the merge or the trial. The sweep just before it, on the same app code, found one loss that is left as a known limit: seed 1600006, below.

A run at 900 steps makes about 80 to 100 merges, and one at 2,600 about 225 to 280. The first merge leaves a median of 0 to 8 conflicts open; the 90th percentile is 4 to 10, and the most was 18.

On the merged branch, `2114a70c` but for one line of `PRODUCT.md`:

- The type check, Biome and all 6,074 tests pass. I ran the parts of `bun run check` separately, with the tests in two shards, because of this machine's limits.
- `bun run build`, `bun run check:versions`, `bun run check:undo` and `bun run check:sync` pass.

**Cost:** one base adds 3.7 MB at day 290 of the `measure:history` world, whose log is 117.7 MB for the year. Every base is kept, so ten merges at that size keep 37 MB. Nothing thins them yet. Comparing takes about 75 ms for each base in doubt on a world of 4.6 MB.

**Time:** bringing 5,000 changes into another version took 681 ms.

### Known limits

- **A listed text can go off the list when the same words are listed twice** (seed 1600006, `dismissals`, 900 steps; 23 steps are enough). It takes Use as Main more than once, with one copy taken in one version and dismissed in the other. Use as Main lists that copy again, and the next merge ends it, as the base says "taken" and the other version "dismissed". It wasn't fixed, by the lead's ruling on chained cases, and needs an item in the mission. A likely fix is for the agreed base to say what the other version says when both had settled the text. History has the text.
- **A version started from a past moment loses what its source has deleted since,** once the source is merged into it. An ordinary deletion is a change like any other.
- **A listed text can be offered again** when one version took it and then deleted the page, and the other had changed the same place. This is sync's own rule, and needs no base in doubt.
- **A base in doubt has a price** (decision 4): more texts are listed after a restore or a whole-world undo, the older text can be the one in place with the newer listed, a paragraph deleted on purpose can come back once, and the states of bases in doubt stay stored.
- Dismissing a merge's listed text, then undoing and redoing that merge, lists the text once more.
- In a world that syncs, any going back that another device ever sent puts a version started from a past moment in doubt. This device's log doesn't say when it arrived, so more is listed than needed.
- A backup with history has file version 9 once two versions have been merged, and older builds refuse it. Without a merge it stays at 8.
- As the item says: a conversation that went on in both versions is copied again when they are merged back and forth, and undoing a merge can leave a conflict listed whose texts now match.

### For later items

- **worldcrafter-9xrl** syncs the list of bases, so it has to carry `inDoubt` and `startInDoubt`.
- **worldcrafter-giw1 and worldcrafter-9xrl:** `takeIn` in `sync/client.ts` passes `live.doubts`, and `writeSync` in `storage/indexeddb-sync.ts` has one line that applies it. Keep that line when changing the file. How far another device went back can't be compared with this device's own `seq`s, so all bases of the pair are put in doubt. The same goes for undoing another device's change, once that is possible.

### Responses

- 2-uvvq.1: fixed in 1b540d8497b371385b42c92b8ee3f5fb516ad034
- 2-uvvq.2: fixed in 1b540d8497b371385b42c92b8ee3f5fb516ad034
- 3-2yt8.3: fixed in 7295c964001fdbe833cb3213828576fb04c0cc9e
- 3-2yt8.4: fixed in 7295c964001fdbe833cb3213828576fb04c0cc9e
- 4-vrxg.3: fixed in fae39354008f8ef45f1be2220b123dd9999cc9c9

## Rulings

- Round 3: fix, by thread:delegated-task:command%3Amcp%3A1c5f0e53-c09c-4963-a8db-5e3bfa91bbf0%3Adelegate-task%3A7a0c9d88-13f0-4f27-903d-006f14643e30, 2026-12-25T11:14:20.314Z: Round 3's findings 3, 4 and 6, the trial's two blind spots, and the second reader's two cases are fixed on the branch; one more round checks those fixes and then it merges. A new loss that needs a restore or whole-world undo, its own undo and a dismissal chained together becomes a mission item and does not hold the merge (notes.md, 2026-12-25).
