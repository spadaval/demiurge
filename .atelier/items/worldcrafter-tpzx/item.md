---
schema: atelier.item
schema_version: 3
id: worldcrafter-tpzx
title: Combine what two devices wrote apart, and list what clashed
status: building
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

- [ ] Each row of decision 3 in the mission's `decisions.md` holds and has named tests, for paragraphs, titles, story fields, scene order, beats, alternatives and tree nodes.
- [ ] A block that one device moved, accepted out of an AI segment or deleted while the other edited it is in the document exactly once.
- [ ] The device that syncs second rebases its unsent entries as `architecture.md` ("Combining rebases the unsent entries") describes. Replaying the server's log gives exactly the server's records at every revision, and a world the app can load after every entry.
- [ ] After a clash, undoing the later edit with worldcrafter-cphx's undo brings back the other device's text, and undoing an edit to a document that was deleted elsewhere removes it again. An edit made and undone while apart doesn't touch the other device's change to the same part.
- [ ] If another device syncs first, the same entries are rebased again. Nothing is applied twice, a part has one open conflict that offers the newest text, and no newer text from the other device is replaced by its own older text. A named test has one device edit the same paragraph before each of the other's two tries, with typing in between. Another has the second arrival be about something else, and the first conflict is still listed. The property test's failures include both, and an answer lost before another device pushes.
- [ ] A conflict is a record that holds both texts, where it is, and which devices and changes they came from. It reaches every device, a new one with its first download. Taking the other text or dismissing it ends it on every device. Editing that part again doesn't. Tests cover two devices that settle one conflict differently while apart.
- [ ] Two devices that both replied in one discussion end with every message once, in an order both agree on, and a topic that `readTopic` accepts, including when either still waits for an answer.
- [ ] A world file or an earlier state restored on one device while another writes loses neither, and every device can still replay the log.
- [ ] Every combined world passes the checks the app makes when it loads one. If no combination does, the sync stops, both devices keep what they had, and the error says what clashed.
- [ ] The property test of mission criteria 1 and 2 passes on memory and IndexedDB storage, with failures injected around each write and each request. Its length and seeds are in the report.
- [ ] A device on a build that doesn't know a kind of record keeps it unchanged and pushes nothing it can't load.
- [ ] `cd app && bun run check` passes.
- [ ] Two devices that undo the same change while apart end with it undone once (decision 11): worldcrafter-cphx derives an undo's ID from the change it undoes, so both write the same change ID, and the rebase leaves the second device's undo entries empty. A named test covers it, and one where the two undos could take back different parts because the devices' worlds differed.
- [ ] The stores this item adds come with `DB_VERSION` 14, in an upgrade step that creates only its own stores and is tested on a fixture world made by a build at 13. Step 13's `carryCatalog` gate is unchanged, so it never runs again on a world already at 13.
- [ ] Two devices that each opened the same old world have each recorded `clearOldHistory`'s change (`app/src/app/old-history.ts`, label `clearReplacedText`, to annotations). A named test combines them: the result holds the clean-up once and lists no conflict.
- [ ] In `indexeddb.ts`, `indexeddb-history.ts`, `memory.ts` and `memory-history.ts` this item only adds. It changes no existing function's behaviour there.
- [ ] The device stores `outlived` (decision 12), written in the transaction that moves the agreed revision, on memory and IndexedDB storage. A test with that store's write left out fails the property test.
- [ ] `rebase` is given the entries that arrived, in order. Nothing outside `app/src/sync/combine/` calls the three-state `merge` without the memory: it either takes the memory or is no longer exported.
- [ ] A device that undoes a deletion it has already synced, after another device edited the document: decide whether the other device's edits stay in place, as they do when the deletion wasn't sent yet, and say so in the mission's `decisions.md` (review finding `1-lkfs.3` of worldcrafter-dpeh). A named test shows the rule chosen.
- [ ] When both devices replied in a discussion the topic has no agent session (`session: null, answered: 0`) and a waiting question has `run: 1`. `take` in `app/src/talk` handles that, and an answer already on its way that no longer matches is not written into the topic.
- [ ] A restore leaves conflict records alone.
- [ ] After any change to the rule in `app/src/sync/combine/`, `bun scripts/combine-trial.ts` is run again, and the report gives its seeds and steps.
- [ ] The random run fails when a dismissed conflict comes back. Today only two named tests in `sync.test.ts` catch it: with `unmoved` in `conflicts.ts` put back as it was, seed 766 at 80 steps still passes (second review of worldcrafter-dpeh's fixes).

## Scope

Builds on worldcrafter-dpeh, which wrote the merge, the rebase, the conflict rule and the three-device property test in memory (`app/src/sync/combine/`). This item wires those functions to storage and the protocol, runs the same property test on memory and IndexedDB storage, and settles the conflict record's stored format. Where a Done when line was already shown by worldcrafter-dpeh on plain records, show it here on storage.

In: combining, the conflict format and its queries, and applying the result to storage. Story trees' own `copy` records for losing edits are replaced by the same conflicts. No world holds any, since sync was never on.

Out: open editors and any screen (worldcrafter-avfl).
