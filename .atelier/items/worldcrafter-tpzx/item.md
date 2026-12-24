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

The sequences the first review found, where a paragraph was lost with nothing listed, are fixed on memory and IndexedDB, and so are more faults of the same kind that longer runs found. Nearly all had one cause: a deletion was taken to say something about the texts in the document. Now it says only that the document goes (decision 14). Decision 13's shortcut is out.

Two devices that wrote apart end with one world holding both devices' work, and what clashed is listed with both texts. This is proved against the Worker's own code over SQLite, with failures injected. It is not proved on Cloudflare's D1, in a real browser or with open editors. Nothing in the app calls it yet, and nothing is deployed.

### Every change to the rule since `7b2915ca`

I put each fault back alone on the final code. The tests named are in `stored.test.ts`, on both storages, and fail then. "Random" means that the deletion seeds in `trial.test.ts` fail too.

**Since round 1:**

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
| Otherwise a dismissal is final while the document is gone, for the text dismissed and no other (`combineTexts`, `ended` in `rebase`) | "a text dismissed after both deleted it doesn't come back", "a text dismissed once its document was gone…", "deleted by both, and then dismissed by one…", "typed and deleted by both, where one dismissed another text" |
| If a third device then keeps the document, the text is listed again (`gone` in `sideOf`) | "a text dismissed once its document was gone is listed again when a third keeps it" |
| Taking a listed text, or having it in the document again, isn't dismissing it (`idleEdits`, `ended` in `stepOn`) | "a listed text that is taken before its document goes isn't dismissed", "… that is standing again…" |
| A deleted passage lists its clashes like a deleted document, also when it was put back and deleted again (`mergeBranches`) | "a passage deleted with what was typed in one of its alternatives", "a passage put back, typed in and deleted again…" |
| A deletion both had agreed on isn't listed again (`mergeCluster`). It held before for whole records and now does for an alternative | "an alternative deleted and put back…" |

**From round 1, unchanged:**

| Change | Fails without it |
|---|---|
| A record combined whole is split into its parts again (`mergeHeld`) | "paragraphs one device gave IDs, while the other wrote elsewhere" (new) |
| `from` and `kept` say where a conflict's texts came from. They don't decide what is listed | "says which device and change…", and for carrying `kept` over "still says what was left in place…" (new) |
| The three-state `merge` is gone, and `rebase` needs the memory | |

**Decision 13 now:** undoing a deletion that was already sent puts this device's text back and lists what the other device wrote. The shortcut couldn't be made safe: whether the other device had taken a text in or only listed it isn't something this device knows.

**Decision 14 now:** a deletion says nothing about the texts in the record. If an edit keeps the record, each side's last text is combined as if nothing had been deleted. `decisions.md` has what follows from it. `architecture.md` and `docs/rebuild/sync.md` are corrected.

### The other findings

- **The check now sees finding 4.** `checkTexts` fails when a text went only because its document was deleted, and the document is still there. With the fault put back, 84 of 2,500 deletion seeds fail. The check also got one looser: see 755651 below.
- **Finding `1-t7l9.4`:** all four parts have a named test. For `outlived` they are "a document both have deleted is forgotten once its push is heard of" (`pushAll`) and "… once a lost push is found" (`takeIn`).
- **Aborts in sync's own writes:** 338 of the 4,683 aborted writes in the ordinary IndexedDB run, and 513 of 6,004 in the one with deletions, landed in sync's own writes. Two new tests don't leave it to chance: one ends a combining write at every change it makes and finds everything as it was, the other does so for the write after a push, and the next sync makes up for it.

### The seeds left open

| Seed | Fault in | Why |
|---|---|---|
| 760151, 761877 (memory), 770593 (IndexedDB) | The rule | Decision 13's shortcut, finding 1. They fail on the submitted rule and pass on it with only the shortcut out |
| 760243 (memory) | The rule | The device remembered the old agreed text and not the server's last one, finding 2's cause. It fails again with that put back |
| 755651 (rule), and also 750087 from finding 2 | The check | The dismissed text stood in the document when its device deleted it. Another device that hadn't heard of that then wrote over the text and lists it, as it should. The check allowed this for a document that is there, but looked for the text in one that was gone. The rule was right in both |

**The check is looser in eight more places.** I traced each to a run where the rule did as decided and nothing was lost:

- A text can be listed again if someone who hadn't heard of the dismissal deleted the document it stood in (805399, 805561). The list was then the only place that said it.
- Undoing the edit that had kept a document takes the document away, and says again what was said last before it (900462, 911555).
- A listed text can go when somebody replaced it on the server, although the last agreed records no longer had the passage (923876). This counts only while the server has the passage, so a deletion can't excuse it.
- A record that arrived made and deleted again counts as touched by the server.
- A text can be listed again if one device listed it and another dismissed it, and neither had heard of the other (966613, 970885). Neither came first, so nothing says it was settled, and the cost is one conflict too many.
- A text dismissed because its document was gone can be listed again once another device keeps the document (956690, 967445, 974106, 975113, 976021, 905689). I first made that dismissal final instead, and the next long run lost a text in three seeds (808254, 977652, 992983). By your ruling on decision 13, the conflict too many is the better one.
- A document kept for an edit brings back all it said, and with it a text dismissed elsewhere meanwhile (956165). The check looked only at entries as they were first written, not as they landed.
- The frame of an AI segment may go when the two devices each took out one of its last two paragraphs (912649). The rule has always done that, and the frame holds no writing.

With all of this in, the check still fails the submitted rule on 211 of the deletion seeds 1 to 2,500, and on 720550, 752460 and 730395. The final rule passes them all, and 811588 too.

### What was run

All with the final code and `bun scripts/trial-sweep.ts`, which is new: it goes on past a failure and lists every seed that failed.

| What | Steps | Seeds | How many | Failed |
|---|---|---|---|---|
| Rule, ordinary | 80 | 720001 to 723000, 740001 to 762000 | 25,000 | 0 |
| Rule, deletions | 80 | 750001 to 775000, 900001 to 920000 | 45,000 | 0 |
| Rule, ordinary | 200 | 800001 to 809000, 900001 to 940000 | 49,000 | 0 |
| Rule, deletions | 200 | 800001 to 809000, 940001 to 1015000 | 84,000 | 0 |
| Memory, ordinary | 80 | 700001 to 705000 | 5,000 | 0 |
| Memory, deletions | 80 | 730001 to 731700, 760001 to 763400 | 5,100 | 0 |
| Memory, ordinary | 200 | 810001 to 811750 | 1,750 | 0 |
| IndexedDB, ordinary | 80 | 710001 to 712000 | 2,000 | 0 |
| IndexedDB, deletions | 80 | 770001 to 772000 | 2,000 | 0 |

These ran on the code of `9d0914ee`. What came after it is docs and records only.

- **In `bun run check`:** deletion seeds 1 to 300, 515, 1391 and 1750 of the rule are added, about 4 seconds. They catch the faults behind findings 2 and 3 and the second reviewer's. Finding 1's fault was in `stored.ts`, so deletion seeds 760151 and 770593 are added to the run on storage, which fails with it put back.
- **The longest runs found the last faults.** Losing seeds were about 1 in 20,000 at 200 steps, so a rarer fault may be left. The table says what was looked at, not that none exists.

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

`cd app && TMPDIR=/var/tmp bun run check` on `cde36153`, which has `origin/master` (`fab1138a`) merged in, passes:

    5422 pass, 0 fail, 357150 expect() calls
    Ran 5422 tests across 223 files. [188.62s]

### Responses

- 1-t7l9.1: fixed in 9d0914eefbcf2ba0b3538e33f69bbfe3590dc148
- 1-t7l9.2: fixed in 9d0914eefbcf2ba0b3538e33f69bbfe3590dc148
- 1-t7l9.3: fixed in 9d0914eefbcf2ba0b3538e33f69bbfe3590dc148
