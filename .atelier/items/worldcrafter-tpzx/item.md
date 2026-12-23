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

Two devices that wrote apart now end with one world holding both devices' work, and what clashed is listed with both texts. This is proved on memory and IndexedDB storage against the Worker's own code over SQLite, with failures injected. It is not proved on Cloudflare's D1, in a real browser or with open editors. Nothing in the app calls it yet, and nothing is deployed.

### Changes to the rule in `app/src/sync/combine/`: these need their own review

1. **A text that would have been lost is now listed** (`onto`, `mergeRecord` and `mergeCluster` in `merge.ts`; decision 14). A device typed a paragraph, deleted the document and sent both together, while another device edited the same paragraph. The document stays for the edit. The typed text was dropped without a word, so undoing the deletion later couldn't bring it back. The storage run found it with `DELETIONS` seed 8 at 80 steps, which is now in `bun run check`.
2. **A record that was combined whole is split into its parts again** (`mergeHeld`). Otherwise it would differ from what storage reads back. I found this by reading the code, not from a failing seed.
3. **Undoing a synced deletion keeps the other device's edits in place** (decision 13, finding `1-lkfs.3` of worldcrafter-dpeh). The merge itself is unchanged. `undoneDeletions` in `stored.ts` finds in the log what the document said before the deletion, and passes it to `rebase` as `outlived`. It doesn't cover undoing the deletion of a single paragraph or restoring an earlier state: those still list the other device's text.
4. **A conflict says where its texts came from.** `from` names the device and change, and `kept` is the text that was in place when they were listed. This decides nothing about which texts are listed.
5. **The three-state `merge` is gone.** `rebase` is the only way in, and the memory is required.

`decisions.md` has 13 and 14, and `architecture.md` is corrected where it described the exported `merge`, the permanent entries and the trees' copies.

### What was run

Each storage run has three devices writing, undoing, restoring, settling and syncing, and a fourth that opens the world at the end. It uses the real `syncWorld`, `undoChange` and `settleConflict`. The injected failures are a lost request, a lost answer, a refused write, a write whose answer is lost, a write that beats the sync to storage, a late request and, on IndexedDB only, a transaction aborted partway. Memory writes in one go, so it can't stop halfway.

| Run, with the final rule | Seeds | Steps |
|---|---|---|
| Memory | 1000 to 1449 | 80 |
| Memory | 5000 to 5179 | 200 |
| Memory, mostly deletions | 1 to 160 | 80 |
| IndexedDB | 2000 to 2149 (385 aborted transactions) | 80 |
| IndexedDB | 3000 to 3019 | 80 |
| Rule alone, `combine-trial.ts` | 1 to 3000 | 80 |
| Rule alone, `combine-trial.ts` | 20001 to 20500 | 200 |

Nothing was lost in any of them. These are far shorter than worldcrafter-dpeh's 11.8 million steps, so a rare fault in change 1 could still be there. A reviewer with time should run both scripts longer.

- **In `bun run check`:** 14 seeds on memory, 10 on IndexedDB, and deletion seeds 8 and 3058, in 5 to 7 seconds. The older run of the rule alone, 1,000 seeds, took 21 seconds on this loaded machine. For 300 seeds it took 7.1 seconds against 5.8 on master, one run each.
- **The run notices breaks.** Of 40 seeds, 21 fail when the conflict entry isn't written, 36 when the rewritten entries aren't, and all 40 when the agreed records aren't. Without the `outlived` write, deletion seed 3058 fails, and a test pins that.
- **A dismissed conflict that comes back** now fails the run. With worldcrafter-dpeh's old `unmoved` put back, seeds 1 to 1000 still pass and seed 1597 at 80 steps fails. That seed is pinned in `trial.test.ts`.

The named tests are in `stored.test.ts` (each on both storages), `client.test.ts` (copied profiles, and two devices undoing the same change), `sync-store.test.ts`, `sync-upgrade.test.ts` and `talk/combined.test.ts`.

### Also changed

- **Storage.** `DB_VERSION` 14 adds one store, `syncOutlived`. In the four shared files I only added, apart from exporting `getChange` and naming a returned value in `memory.ts`. No existing function behaves differently.
- **Discussions.** When both devices replied, the next reply starts a new session that has read every message. An answer already on its way is not written if the discussion has changed since.
- **Story trees.** Their `copy` records, `settleCopy` and the page's choice between two texts are removed. Until worldcrafter-avfl, no page shows a clash in a tree. `bun run check:story-trees` passes on the built app.
- **An error worth knowing.** If the combined world wouldn't load, `syncWorld` answers `cannot_combine` with the records that clashed, and neither side changes.

### For later items

- **worldcrafter-avfl:** `listConflicts`, `conflictsOf` and `settleConflict` are in `app/src/sync/conflicts.ts`. `settleConflict` needs open editors held, as an undo does, and refuses to delete talk records. Conflicts in tree pages, titles and names need a place on the tree page. Replying where the session hasn't arrived still fails with `no_session`.
- **worldcrafter-m2op:** `worldAt`, `recordAt` and `undoChange` see only this device's own log. By my reading, restoring an earlier moment in a synced world would leave out what other devices wrote; I haven't tested it. When two devices undo the same change, the second one's entries are empty, so its history doesn't list the undo until the logs are listed together.
- **worldcrafter-qzzq:** two devices that each reply first in a discussion the model raised both use the session ID `topicSessionId(id)`. Their session records would share a key once sessions sync.
- **worldcrafter-9xrl:** only Main syncs. An entry that was a `start` can become an `edit` when it is rewritten.

### Final check

`cd app && TMPDIR=/var/tmp bun run check` exits 0: `Ran 5289 tests across 210 files. [239.36s]`, with 5289 pass and 0 fail. The first full run failed one test, "only src/storage touches IndexedDB", because a test helper of mine was in the wrong folder. I moved it to `src/storage/trial-storage.ts`.
