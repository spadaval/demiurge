# Sync decisions

Decided with Sumeet on 2026-12-23 where marked. The rest are the planner's, and the lead may change them with a reason.

## 1. Where does a world live?

**Sumeet:** each device keeps the whole world in IndexedDB, as now. The server keeps every world in one D1 database, with a world ID on each row.

Considered: files in a bucket (nothing on the server could read inside a world, which MCP and publishing need), a Durable Object for each world (Sumeet didn't want one per world), and SQLite or Turso in the browser (one tab at a time, a large download, and a rewrite of working storage).

## 2. Who decides the order, and who combines changes?

**Decision:** the server numbers pushes and nothing more. The device that syncs second combines.

Each world on the server has a revision. A push says which revision it was built on, and the server takes it only if that is still the newest, in one transaction. Otherwise the device pulls, combines what arrived with its own unsent changes, and pushes again. So the server's log is one line, every push was made with everything before it in view, and each combination happens once, on one device. Other devices take the result as written. To combine, the device rebases its unsent entries on what arrived, as Git's rebase does.

An earlier idea was for every device to work out the same world from the same entries, which amounts to a CRDT for paragraphs. It was dropped because every build would then need identical rules for ever, and a device would have to replay old history whenever late entries arrived. Here a new build can improve the rules without disagreeing with an old one.

The cost is that devices can't sync without the server. They couldn't reach each other anyway.

## 3. What happens when both devices changed something?

The parts are those of `splitRecord` (`app/src/storage/change-log.ts`): a paragraph, a title, a field of a story record, one passage alternative.

| Both devices, since they last agreed | Result |
|---|---|
| Changed different parts | Both stay |
| Made the same change | Nothing to say |
| Changed the same part | The device syncing second keeps its own. The other text is listed as a conflict |
| Added, removed or moved items in one list (paragraph order, scene order, beats) | Both sets of additions, removals and moves apply. If both moved the same item, the second device's place wins, and that isn't listed |
| One edited what the other deleted | It stays, with the edit, and the deletion is listed |
| Both replied in one discussion | Both stay, the second device's messages numbered after the first's |
| Changed something kept whole (an old-style timeline or outline) | As for the same part: one stays, the other is listed |

The second device keeps its own text because that is the text in front of the writer.

A conflict is a record with both texts, written by the combining device, so every device shows it. It ends only when someone takes the other text or dismisses it. Editing the part again doesn't end it: the writer is often still typing in that paragraph when the conflict arrives, and the next save would end it before anyone had seen it. If one device takes the other text while another dismisses the conflict, taking wins: it was done with both texts in view, so nothing is lost. If two devices take different texts, that is a new clash on the same part.

## 4. Who writes the server's current records?

**Decision:** the device sends the records its push leaves behind, with the entries, in the same transaction. Every push builds on the newest revision, so those records are exact.

Considered: the Worker working them out from the log. It would need the app's replay code, and Workers' free plan allows 10 ms of CPU for each request.

The records can always be rebuilt from the log, and a check in `app/scripts/` compares the two.

## 5. How is a world known on the server?

**Decision:** by a new ID made when sync is turned on. The local ID can't be used: every browser's first world is `default`, so two unrelated worlds would share it.

A world reaches a second device only by being opened from the server there, as a new local world. A world that already exists on the second device is never merged into it. Each server world belongs to the Cloudflare Access identity that created it, and nobody else can list, read or write it.

## 6. How much history does a new device fetch?

**Decision:** the current records first, so writing can start, and then the log in the background. Until it has arrived, history says it is still loading. Combining needs only what has changed since the device last synced.

## 7. What is compressed, and what isn't?

**Decision:** log entries travel and are stored as compressed bundles the server never opens. Current records are stored as plain JSON, one row each, because MCP and publishing will read them. In a day's simulated writing the log compressed about 17 times when taken as a whole. Small bundles do worse, and criterion 6 measures it.

## 8. What about stored requests and agent sessions?

**Decision:** they sync too, because the log links to them, but in an item of their own (worldcrafter-qzzq) after the writing works. They may be the largest thing a world holds, so that item measures them first. Until they have arrived on a device, the link says where they are.

## 9. When does sync run?

**Decision:** when the world opens, when its tab comes back into view or the network returns, shortly after a save, and every minute or so while the tab is visible. Only the writer tab syncs. The writer can also press **Sync now**.

## 10. How does a discussion go on when two devices use it?

**Decision:** an agent session is only ever continued by the device that started it. On another device, or when both have replied, the next reply starts a new session that takes up the discussion's messages. So two devices never write the same session, and a discussion can go on before its session has arrived. The cost is that the model no longer sees the tool results of the older session, only what was said.

## 11. What if two devices undo the same change while apart?

**Decision (lead, 2026-12-23):** it is one undo. worldcrafter-cphx derives an undo's ID from the change it undoes, so both devices record it under the same change ID, and history lists it once, with an entry from each device. That follows decision 3: both made the same change, so there is nothing to say. Where the two undos differ, because one device's world let it take back a part the other's didn't, the parts combine like any other change.

Considered: a separate ID for each device's undo. History would then show the change undone twice, and undoing one of the undos would do nothing the writer could see.

## 12. Where did the three-device test overrule the plan?

**Decision (lead, 2026-12-23):** in two places, both found by worldcrafter-dpeh's random test and confirmed by two reviewers who put the planned rule back and watched it fail. `architecture.md` now says what the code does.

1. **Which texts a conflict lists.** The plan said a new clash adds the server's text and takes out the agreed text if it is listed. That loses a text: A lands one, B lists it but its push is refused because C has landed its own, and on B's retry A's text leaves the list though neither B nor C replaced it with it in view. The rule now: for each part, the text in place and the listed texts are one set, and the two devices' sets are merged three ways.
2. **Records kept after a deletion.** The plan compared three states. When a device keeps a record another deleted, the agreed state forgets the record. If a second device keeps it too, an old paragraph the first never touched goes on top of the second's edit, which is listed as a clash. Nothing is lost, but the writer sees stale text in place and a conflict for a paragraph nobody disputed. The rule now: a device remembers, for each record it kept, the last text it had in common with the server.

The checks the reviewers asked for then found two more faults, fixed before the merge and reviewed by Grok 4.6:

3. **One alternative kept for being in use.** A device that had only chosen an alternative another device deleted put its old text over a third device's edit of it. The memory of rule 2 now covers a single alternative as well as a whole record.
4. **A dismissed conflict came back** when the listed text had been typed in place, or when it was about an alternative whose passage was then deleted. Whether a list has changed is now judged without the text in place.

Both choices the planner made on purpose held: an open conflict is updated on a retry and never dropped and worked out again, and a restore is recorded as differences and merged like other changes.

The case this left open, a device that undoes a deletion it has already synced, is decision 13.

## 13. Whose text is in place when a synced deletion is undone?

**Decision (worldcrafter-tpzx, 2026-12-23, after its first review):** this device's own, and the other device's texts are listed. Say this device deletes a document and syncs, another device edits the document and so keeps it, and this device undoes its deletion before it hears of that. The document is there as this device had it, with one conflict for each part the other device changed. The note that the document was deleted goes. Undoing the deletion of a single paragraph and restoring an earlier state do the same.

It is different when this device had already combined the other's edit with its deletion. The document is there by then, with the other device's text in place and this device's last one listed, and undoing the deletion leaves both so. The first version put this device's old text over the other's paragraph, and nothing offered that paragraph any more (found in the second review).

The first version put the other device's edits in place and listed nothing, as when the deletion was never sent. It took what the document said before the deletion for a text both devices had in common. That isn't always so: the other device may only have had one of its texts listed as a clash, and then that text was dropped with nothing said. Telling the two cases apart needs to know what the other device had listed, and this device doesn't. A conflict too many can be dismissed, and a lost text can't be brought back, so the shortcut is gone.

## 14. What does a deletion say about the texts in the record?

**Decision (worldcrafter-tpzx, 2026-12-23, after its first review):** nothing. A deletion says that the record goes. If another device's edit keeps the record, or a passage in it, what each side said last is combined as if nothing had been deleted: a part only one of them changed stays as changed, and a part both changed keeps the text of the edit and lists the other. It is the same whichever device deleted and whichever combines.

From this follows, each with a named test in `app/src/sync/combine/stored.test.ts`:

- **A text typed and deleted together with its document is listed** if another device edited the same paragraph. The first version did this only when the deletion came from the other device.
- **What the server said last of a deleted record is what both have in common from then on.** This device has all of it in view once it has combined, in place or listed. So a text that is then dismissed stays dismissed. This doesn't hold for one alternative of a passage that stays: its last text isn't combined, so what was agreed on before still counts.
- **What a device said last leaves out what it had undone.** An undo that takes a record away takes back the texts it was made with. A text typed over with the old one again counts as never typed, and undoing a deletion brings back what was known before it.
- **If both deleted the record, it is gone, and what is listed about it stays listed.** If both had also written in it, that is a conflict too, although the record is gone. A third device may still keep the record for an edit of its own, and the log only has what one of the two said last.
- **A deletion on one device and a dismissal on another don't add up to a loss.** One device may delete a document because a text of it is listed, while another dismisses that conflict because the text stands in the document. The conflict stays. A text dismissed after its document was already deleted stays dismissed while the document is gone: it wasn't dismissed because it stood there. If another device keeps the document, the text is listed again, whichever device syncs first. Making that dismissal final as well was tried, and it lost texts. Nothing is listed when one device let a text go with its document and another dismissed the same text while something else stood in its place: nobody is left who wants it.

A paragraph, beat or alternative that its writer deletes by itself is different: that is an edit to a record they had in view, and the text is replaced, as decision 3 says.

## 15. When is a dismissed conflict listed again?

**Decision (worldcrafter-tpzx, 2026-12-23, after its second review):** in the five cases below. In each, another device did something before it had heard of the dismissal, and making the dismissal final would lose a text or hide a clash its writer never saw.

1. **Another device put the text in place meanwhile.** It took the text from the list, typed it, or undid something so that it stood there again. Taking wins over dismissing (decision 3). If a third device has written over it since, the list is the only place left that has it.
2. **Another device listed the same text itself.** It found the same clash, or combined its own unsent writing with it, and hadn't heard that this one was settled. Neither came first, so nothing says the second one was settled too.
3. **The text was dismissed when what it is about was gone, and another device keeps that.** The document or passage had been deleted, so there was nothing to put the text in. Once it is back the writer has a real choice again. The note that a document was deleted returns the same way. A dismissal also counts as one of these if the deletion reached the server, or the dismissing device, before the dismissal was sent. The log doesn't say whether the writer knew of the deletion then.
4. **A deleted document came back with the text in it.** Another device's edit kept the document, and a kept document has what each side said last (decision 14). If something else then stands there, the text is listed.
5. **The text stood in the document when it was dismissed from the list.** Dismissing it there says only that the list needn't repeat it. If another device then has something else in that place, or deletes the document with the text in it, the list is the only place that has it.

**Known limit (Sumeet, 2026-12-23):** now and then a dismissed conflict returns for none of these reasons. It is a nuisance and loses no writing, so it doesn't block sync, and more of these are not worth fixing for a prototype. The three-device test counts them and names the seeds without failing (`countReturned` in `app/src/sync/combine/trial-checks.ts`). One such run is deletion seed 2015294 at 200 steps: a device keeps a deleted document for an edit, then deletes it after all, and its unsent entries list a text that another device has dismissed in the document meanwhile. Losing a text without listing it, and devices that end up different, still fail the test.

What the writer can be told in every case: another device wrote, kept or deleted something here before it heard that this was settled. A lost or refused push, an edit that was made and undone again, or an edit to another part of the document shouldn't bring one back, and each has a named test or a pinned seed.
