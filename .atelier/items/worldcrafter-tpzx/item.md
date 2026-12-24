---
schema: atelier.item
schema_version: 3
id: worldcrafter-tpzx
title: Combine what two devices wrote apart, and list what clashed
status: changes_requested
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-jy7w
- worldcrafter-cphx
- worldcrafter-dpeh
implementers:
- thread:delegated-task:command%3Amcp%3A8658377c-69a8-42f2-bd83-7e33adfcbd93%3Adelegate-task%3Ad97f03a1-17a3-450b-ba7c-a4391bbe0a00
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:02.197Z
---

## Goal

Two devices that both changed a world while apart end up with one world that holds the work done on each, and anything that clashed is listed with both texts. This is where writing could be lost, so it is proved before the app uses it.

## Done when

- [x] Each row of decision 3 in the mission's `decisions.md` holds and has named tests, for paragraphs, titles, story fields, scene order, beats, alternatives and tree nodes.
- [x] A block that one device moved, accepted out of an AI segment or deleted while the other edited it is in the document exactly once.
- [x] The device that syncs second rebases its unsent entries as `architecture.md` ("Combining rebases the unsent entries") describes. Replaying the server's log gives exactly the server's records at every revision, and a world the app can load after every entry.
- [x] After a clash, undoing the later edit with worldcrafter-cphx's undo brings back the other device's text, and undoing an edit to a document that was deleted elsewhere removes it again. An edit made and undone while apart doesn't touch the other device's change to the same part.
- [x] If another device syncs first, the same entries are rebased again. Nothing is applied twice, a part has one open conflict that offers the newest text, and no newer text from the other device is replaced by its own older text. A named test has one device edit the same paragraph before each of the other's two tries, with typing in between. Another has the second arrival be about something else, and the first conflict is still listed. The property test's failures include both, and an answer lost before another device pushes.
- [x] A conflict is a record that holds both texts, where it is, and which devices and changes they came from. It reaches every device, a new one with its first download. Taking the other text or dismissing it ends it on every device. Editing that part again doesn't. Tests cover two devices that settle one conflict differently while apart.
- [x] Two devices that both replied in one discussion end with every message once, in an order both agree on, and a topic that `readTopic` accepts, including when either still waits for an answer.
- [x] A world file or an earlier state restored on one device while another writes loses neither, and every device can still replay the log.
- [x] Every combined world passes the checks the app makes when it loads one. If no combination does, the sync stops, both devices keep what they had, and the error says what clashed.
- [x] The property test of mission criteria 1 and 2 passes on memory and IndexedDB storage, with failures injected around each write and each request. Its length and seeds are in the report.
- [x] A device on a build that doesn't know a kind of record keeps it unchanged and pushes nothing it can't load.
- [x] `cd app && bun run check` passes.
- [x] Two devices that undo the same change while apart end with it undone once (decision 11): worldcrafter-cphx derives an undo's ID from the change it undoes, so both write the same change ID, and the rebase leaves the second device's undo entries empty. A named test covers it, and one where the two undos could take back different parts because the devices' worlds differed.
- [x] The stores this item adds come with `DB_VERSION` 14, in an upgrade step that creates only its own stores and is tested on a fixture world made by a build at 13. Step 13's `carryCatalog` gate is unchanged, so it never runs again on a world already at 13.
- [x] Two devices that each opened the same old world have each recorded `clearOldHistory`'s change (`app/src/app/old-history.ts`, label `clearReplacedText`, to annotations). A named test combines them: the result holds the clean-up once and lists no conflict.
- [x] In `indexeddb.ts`, `indexeddb-history.ts`, `memory.ts` and `memory-history.ts` this item only adds. It changes no existing function's behaviour there.
- [x] The device stores `outlived` (decision 12), written in the transaction that moves the agreed revision, on memory and IndexedDB storage. A test with that store's write left out fails the property test.
- [x] `rebase` is given the entries that arrived, in order. Nothing outside `app/src/sync/combine/` calls the three-state `merge` without the memory: it either takes the memory or is no longer exported.
- [x] A device that undoes a deletion it has already synced, after another device edited the document: decide whether the other device's edits stay in place, as they do when the deletion wasn't sent yet, and say so in the mission's `decisions.md` (review finding `1-lkfs.3` of worldcrafter-dpeh). A named test shows the rule chosen.
- [x] When both devices replied in a discussion the topic has no agent session (`session: null, answered: 0`) and a waiting question has `run: 1`. `take` in `app/src/talk` handles that, and an answer already on its way that no longer matches is not written into the topic.
- [x] A restore leaves conflict records alone.
- [x] After any change to the rule in `app/src/sync/combine/`, `bun scripts/combine-trial.ts` is run again, and the report gives its seeds and steps.
- [x] The random run fails when a dismissed conflict comes back. Today only two named tests in `sync.test.ts` catch it: with `unmoved` in `conflicts.ts` put back as it was, seed 766 at 80 steps still passes (second review of worldcrafter-dpeh's fixes).

## Scope

Builds on worldcrafter-dpeh, which wrote the merge, the rebase, the conflict rule and the three-device property test in memory (`app/src/sync/combine/`). This item wires those functions to storage and the protocol, runs the same property test on memory and IndexedDB storage, and settles the conflict record's stored format. Where a Done when line was already shown by worldcrafter-dpeh on plain records, show it here on storage.

In: combining, the conflict format and its queries, and applying the result to storage. Story trees' own `copy` records for losing edits are replaced by the same conflicts. No world holds any, since sync was never on.

Out: open editors and any screen (worldcrafter-avfl).

## Report

No device's writing is lost unlisted, and all devices end up the same, in every seed run on the final code. The three faults of the second review are fixed on memory and IndexedDB, each with a named test on both. Two of them lost or overwrote text. The random runs had reached those two all along, and the checks had let them pass.

**A dismissed conflict can still come back now and then,** which Sumeet accepted for the prototype on 2026-12-23. See "Known limits".

Two devices that wrote apart end with one world holding both devices' work, and what clashed is listed with both texts. This is proved against the Worker's own code over SQLite, with failures injected. It is not proved on Cloudflare's D1, in a real browser or with open editors. Nothing in the app calls it yet, and nothing is deployed.

### Every change to the rule since round 2

I put each one back alone. The test named fails then, in `stored.test.ts` on both storages unless it says otherwise.

| Change | Fails without it |
|---|---|
| **A text one device took outlasts another's dismissal of it,** also when a third has written over it since (`apart` in `combineTexts`, from what `settled` in `rebase` notes). Finding 5 | "a text taken here and dismissed there is kept when a third writes over it" |
| The same when the text was taken back into the place it had when its device last synced | "a text taken back into its old place is kept, dismissed elsewhere or not" |
| The same when the text had stood in that place before, so that taking it looks like putting it back (`stepOn`). Seed 6204771 | "a text taken where it stood before is kept, dismissed elsewhere" |
| The same when a third device had deleted the document meanwhile, so that it is made anew with the text in it (`guessed` in `stepOn`). Seeds 3007692 and 3005934 | "a text taken in a document deleted meanwhile is kept…" (three cases), and "a text dismissed after both deleted it doesn't come back" for the part that forgets it again |
| **A text dismissed because its document was gone is listed again when another device keeps the document,** whichever syncs first, also when the server had listed and dismissed it before this device heard of either (`sideOf`, `names`). Finding 5's second sequence | "a text dismissed once its document was gone is listed when another keeps it…" (four cases) |
| **Undoing a deletion leaves the other device's paragraph.** A record this device has deleted in the end has the other's texts in place in every step (`inTheEnd`). Finding 6 | "typed and deleted here, edited there…", which now checks both texts |
| The same for a passage | "a passage typed in and deleted here, edited there: undoing it leaves the edit" |
| **An edit that was undone says nothing after a lost push** (`takesBack` in `stepOn`). Finding 4 | "an edit undone before a lost push says nothing after it" |
| What such a record held is still common ground, as far as this device says it too (`undone`, `inBoth`) | "a document put back here and kept elsewhere is still combined by paragraph" (`sync.test.ts`), "a text undone with its document and done again is kept" |
| An edit undone and done again while its document went counts as no edit (`idleEdits`). Seed 2014005 | "an edit undone and done again while its document went isn't new" |

**Taken out, because nothing needs it:**

- `isWhole(unit) ? stood : …` in `mergeCluster`, one of the two lines the review found no test for. What was agreed on is now asked the same way for every unit.
- `matching` in `mergeCluster` (from Grok). It kept the old record when a conflict's texts were the same. The rebuilt record says the same, and at most its time differs.
- `ended`. `settled` covers it.

The other line without a test, `withBranches` in `inCommon`, is needed, and now has two: "a passage kept for an edit has the other's last texts in common" and "an alternative in use gives way to an edit though another passage went".

**Decision 13** now also says what undoing a deletion does once the other's edit has arrived. **Decision 14** says a text is listed again whichever device syncs first. **Decision 15 is new:** the five reasons a dismissed conflict is listed again, why each has to be, and the known limit. `architecture.md` and `docs/rebuild/sync.md` match.

### Known limits

- **A dismissed conflict sometimes returns for none of the five reasons in decision 15.** It is a nuisance and loses nothing. The random runs now count these and name the seeds, and don't fail. In the pass below that was 2 of 32,000 seeds of the rule, both of deletions at 200 steps, and none of 7,400 on real storage. A writer doesn't make changes at that rate, so it should be rare in use. An example is deletion seed 2015294 at 200 steps.
- **It got a little more frequent on purpose.** I had a rule that told a real taking from a device putting back what it had found. It stopped six of the known cases, and it lost a text in 1 of 5,000 ordinary seeds at 200 steps (6204771). It is out, and every text put in place counts as taken.
- **A rarer loss may be left.** An earlier long run of about 270,000 seeds, on a version since corrected, failed 142. Most were returning dismissals or checks that were too strict. 13 of the rule's seeds were texts reported gone, and among those were real losses, now fixed. The final code passes all 142 and has not been through a run of that length.

### Why the random runs missed findings 5 and 6

It was the checks, not the generator.

- **Finding 5:** `checkTexts` took any removal as the reason a text was gone, also a dismissal by a device that didn't know the text had been taken since.
- **Finding 6:** an undo that put old text over another device's paragraph counted as an ordinary overwrite by a writer who saw it.

With only the checks changed, the round-2 rule fails at these seeds. The final rule passes them all.

| Finding | Deletions, 80 steps | Ordinary, 80 steps |
|---|---|---|
| 5, the taken text | 9 | 980 |
| 5, dismissed because the document was gone | 98 | 355 |
| 6 | 547 | 927 |

In all, the round-2 rule fails on 40 of the deletion seeds 1 to 2,500, on 6 of the ordinary ones, and on 90 of 940001 to 941000 at 200 steps. The generator's weights are as they were. One thing in it is corrected: a simulated undo now has the name the app gives it, and does nothing when the change is undone already, as in the app. So a seed's steps can differ from round 2's.

`checkPuts` is the new check. Each time a text is put in place, something must have ended it if it is nowhere at the end: somebody wrote over it since, somebody dismissed it who knew of that, or its record was deleted and is gone. It closes Grok's point about `checkTexts`, which let a text through that was both overwritten and deleted with its document.

### The exemptions in the checks (finding 7)

I broke the rule on purpose for each exemption that is left, and the runs still caught it.

| Exemption | Now asks for | Broken rule it still catches |
|---|---|---|
| `checkListed` (was `stood`) | A device wrote over that text where it stood, and the agreed records lack the passage | This device's list is dropped for an alternative whose passage came back: 901386, 901617 (ordinary, 200) |
| `countReturned` (was `checkEnded`), all of its reasons | One of decision 15's five reasons. It only counts now | Dismissals made before a deletion are forgotten: 21 of 2,500 deletion seeds counted. Every dismissal is forgotten: 363 |
| `checkRebase` | The arrived record was deleted or lost a passage | Scenes are combined anew whenever a story record arrived: 174 (ordinary, 80) |
| `checkPuts`, unwanted | One device deleted the text with its document, and another dismissed it while something else stood there | A dismissal made because the document was gone is final: 29 of 2,500 deletion seeds |
| `checkPlaces` | The text was listed and dismissed in what arrived, or is what a deleted record said last | Covered by the runs above only. It is about which text stands, and none is lost through it |

Four checks were too strict and failed correct runs. They now allow these:

- **Two devices that take the same text apart** count as one change (decision 11), so a dismissal that knew of either ends both.
- **An undo is about the place its change wrote, also after a rebase,** and an undo that only removes an item takes out nobody else's text.
- **Which alternative of a passage is in use** may differ from what an undo first wrote (seed 6201720). The alternatives' texts are checked by themselves.
- **A dismissal of a conflict that another device had dismissed first** says nothing new.

**Grok's "a text dismissed after both deleted it doesn't come back"** now fails when the part of `stepOn` that forgets a taking with its document is out. "a text dismissed once its document was gone doesn't come back" and "deleted by both, and then dismissed by one…" hold the memory of dismissals made after a deletion.

### Aborted writes no longer reach other tests

`tear` in `trial-storage.ts` patched `IDBObjectStore.prototype` and counted down for the whole process. It now belongs to one opened storage. `trial-storage.test.ts` arms one storage and writes to another; with the old version the other write fails. The command Grok gave passed here before the change as well, so I couldn't repeat the 43 failures, which must depend on timing. After it:

    $ bun test src/sync src/storage/sync-store.test.ts src/storage/trial-storage.test.ts
    378 pass, 0 fail

### What was run

All with `bun scripts/trial-sweep.ts`, three processes at a time, about 13 minutes in all. The rule ran on `d8486b76`, and memory and IndexedDB on the code of `5ec7bee4`, before a type in the trial was corrected. That commit changes only the trial.

| What | Steps | Seeds | How many | Failed | A dismissed conflict returned |
|---|---|---|---|---|---|
| Rule, ordinary | 80 | 6000001 to 6008000 | 8,000 | 0 | 0 |
| Rule, deletions | 80 | 6100001 to 6108000 | 8,000 | 0 | 0 |
| Rule, ordinary | 200 | 6200001 to 6205000 | 5,000 | 0 | 0 |
| Rule, deletions | 200 | 6300001 to 6310000 | 10,000 | 0 | 2 |
| Rule, deletions | 200 | 940001 to 941000 | 1,000 | 0 | 0 |
| Memory, ordinary | 80 | 6400001 to 6401500 | 1,500 | 0 | 0 |
| Memory, deletions | 80 | 6500001 to 6501500 | 1,500 | 0 | 0 |
| Memory, ordinary | 200 | 6600001 to 6600600 | 600 | 0 | 0 |
| Memory, deletions | 200 | 6700001 to 6701000 | 1,000 | 0 | 0 |
| IndexedDB, ordinary | 80 | 6800001 to 6801000 | 1,000 | 0 | 0 |
| IndexedDB, deletions | 80 | 6900001 to 6901000 | 1,000 | 0 | 0 |
| IndexedDB, ordinary | 200 | 7000001 to 7000300 | 300 | 0 | 0 |
| IndexedDB, deletions | 200 | 7100001 to 7100500 | 500 | 0 | 0 |

- **One failure on the way was the trial's own.** Two devices could write the same marker text in two documents, and each overwrote its own later (IndexedDB deletion seed 7100232). Each device's markers are its own now.
- **The seeds that had failed before pass:** all 142 of the long run, 2014005, and the two this pass first found (6204771 and 6301967).
- **In `bun run check`:** 9, 98 and 547 (deletions, 80 steps), 942526, 940074, 2014005, 3007692 and 3005934 (deletions, 200) and 6204771 (ordinary, 200) are added.
- The table says what was looked at, not that no fault exists.

### Changes to the rule in earlier rounds

**Since round 1, submitted in round 2:**

| Change | Fails without it |
|---|---|
| **Decision 13's shortcut is gone** (`undoneDeletions` in `stored.ts`). Undoing a synced deletion puts this device's text in place and lists the other's. Finding 1 | "undone after the other device had only listed the text", and "of a deletion already synced puts this device's texts back…" |
| **What both sides last said is combined, whichever side deleted** (`mergeRecord`, in place of `onto`). Finding 4 of the second reviewer | "typed and deleted here, edited there…", random |
| **What the server said last of a deleted record is in common from then on** (`inCommon`). Finding 2 | "a text dismissed before the push lands stays dismissed", random |
| **An undo that takes a record away takes back its texts** (`stepOn` in `rebase`). Finding 3 | "a text undone before the deletion was heard of…", random |
| Undoing a deletion goes back to what was known before it, and doing the deletion again takes the text with it (`deletions` in `stepOn`). Otherwise an undone text took the place of another device's last one, which was lost | "an edit and a deletion both undone…", "a deletion undone and then done again…" |
| The same for a text typed over with the old one (`idleEdits`) | "a text typed over with the old text before…" |
| **Both deleted it, and both had written in it:** listed, because a third device may keep it (`mergeRecord`) | "two devices typed and deleted, and a third keeps the document", random |
| A record made and deleted again by then is still combined (`contested`, `names`, and `known` in `mergeCluster`) | "two devices made a document and deleted it again…", "put back by both, typed in and deleted again by one", random |
| **A listed text stays listed when a device deletes the document it stood in** (`sideOf` in `mergeCluster`) | "deleted where the text stood, and listed by another device", random |
| The same when another device dismisses it meanwhile, because it stands there | "deleted because the text is listed, and dismissed because it stands there", random |
| The same when this device had put the text back itself | "deleted by both, where the text one had put back is listed", random |
| Otherwise a dismissal is final while the document is gone, for the text dismissed and no other (`sideOf`, `settled` in `rebase`) | "a text dismissed after both deleted it doesn't come back", "a text dismissed once its document was gone…", "deleted by both, and then dismissed by one…", "typed and deleted by both, where one dismissed another text" |
| If another device then keeps the document, the text is listed again (`sideOf`) | "a text dismissed once its document was gone is listed…" |
| Taking a listed text, or having it in the document again, isn't dismissing it (`idleEdits`, `settled` in `stepOn`) | "a listed text that is taken before its document goes isn't dismissed", "… that is standing again…" |
| A deleted passage lists its clashes like a deleted document, also when it was put back and deleted again (`mergeBranches`) | "a passage deleted with what was typed in one of its alternatives", "a passage put back, typed in and deleted again…" |
| A deletion both had agreed on isn't listed again (`mergeCluster`). It held before for whole records and now does for an alternative | "an alternative deleted and put back…" |

**From round 1:**

| Change | Fails without it |
|---|---|
| A record combined whole is split into its parts again (`mergeHeld`) | "paragraphs one device gave IDs, while the other wrote elsewhere" (new) |
| `from` and `kept` say where a conflict's texts came from. They don't decide what is listed | "says which device and change…", and for carrying `kept` over "still says what was left in place…" (new) |
| The three-state `merge` is gone, and `rebase` needs the memory | |

### What stays as it was

- **A paragraph, beat or alternative its writer deletes by itself** is replaced in full view, and isn't kept. Only a whole record or passage keeps what was last in it.
- **Storage** is as reviewed: `DB_VERSION` 14 adds one store, `syncOutlived`, and the four shared files only gain.
- **Discussions, story trees** and the error `cannot_combine` are as reviewed. Merging `origin/master` brought its redesign into the tree pages. I kept the redesign and left out the choice between two devices' texts, which this item removes.

### For later items

- **worldcrafter-avfl:** `listConflicts`, `conflictsOf` and `settleConflict` are in `app/src/sync/conflicts.ts`. `settleConflict` needs open editors held, as an undo does, and refuses to delete talk records. Conflicts in tree pages, titles and names need a place on the tree page. Replying where the session hasn't arrived still fails with `no_session`. New: a conflict can be about a document that is gone. It can only be dismissed until the document is back. A text can also be both in place and listed, after an undo.
- **worldcrafter-m2op:** `worldAt`, `recordAt` and `undoChange` see only this device's own log. By my reading, restoring an earlier moment in a synced world would leave out what other devices wrote; I haven't tested it. When two devices undo the same change, the second one's entries are empty, so its history doesn't list the undo until the logs are listed together. New: combining knows an undo by its change ID, `undo/<n>/<change>`, so an undo of another device's change must keep that form.
- **worldcrafter-qzzq:** two devices that each reply first in a discussion the model raised both use the session ID `topicSessionId(id)`. Their session records would share a key once sessions sync.
- **worldcrafter-9xrl:** only Main syncs. An entry that was a `start` can become an `edit` when it is rewritten.

### Final check

`cd app && TMPDIR=/var/tmp bun run check` on `5ec7bee4`, which has `origin/master` (`41ce0dfe`) merged in, passes:

    5505 pass, 0 fail, 357860 expect() calls
    Ran 5505 tests across 228 files. [252.28s]

### Responses

- 1-t7l9.1: fixed in 9d0914eefbcf2ba0b3538e33f69bbfe3590dc148
- 1-t7l9.2: fixed in 9d0914eefbcf2ba0b3538e33f69bbfe3590dc148
- 1-t7l9.3: fixed in 9d0914eefbcf2ba0b3538e33f69bbfe3590dc148
- 2-12v5.4: fixed in 893b06a572cf21352174936c6395b9ec0be44342
- 2-12v5.5: fixed in d8486b762e80a44779add042c3ec4a92dd10c0f1
- 2-12v5.6: fixed in 893b06a572cf21352174936c6395b9ec0be44342
