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
2. **Records kept after a deletion.** Replaced by decision 16. The plan compared three states, and the agreed one forgot a record that another device had deleted.

The checks the reviewers asked for then found two more faults, fixed before the merge and reviewed by Grok 4.6:

3. **One alternative kept for being in use.** A device that had only chosen an alternative another device deleted put its old text over a third device's edit of it. What a deleted alternative last said is kept now too (decision 16).
4. **A dismissed conflict came back** when the listed text had been typed in place, or when it was about an alternative whose passage was then deleted. Whether a list has changed is now judged without the text in place.

Both choices the planner made on purpose held: an open conflict is updated on a retry and never dropped and worked out again, and a restore is recorded as differences and merged like other changes.

Item 1's sets are still merged three ways, but a text that is settled is now marked and stays in the record (decision 16).

## 13. Whose text is in place when a synced deletion is undone?

Replaced by decision 16.

## 14. What does a deletion say about the texts in the record?

Replaced by decision 16.

## 15. When is a dismissed conflict listed again?

Replaced by decision 16.

## 16. What happens to something that is deleted?

**Decision (Sumeet's ruling on worldcrafter-tpzx, built in worldcrafter-zgie, 2026-12-23):** it is marked as deleted and keeps what it last said. This replaces decisions 13, 14 and 15 and what decision 12 said about records kept after a deletion.

Sync used to remove deleted records, and combining then worked out from the log what they had said. That took a special case for each way a deletion could meet an edit, and each review found another one that lost a text. With the contents kept, a deletion is merged by the same rule as everything else.

**What is kept.** The server and each device's agreed records keep a deleted record with its contents. For a record that stays, the agreed records also keep the paragraphs, beats, passages and alternatives deleted from it. The app sees neither. They are kept forever for now.

**How it is merged.** Two questions, each answered three ways:

- *What does it say?* A part only one device changed says what that device made of it. If both changed it, this device's text stays in place if the part is there on this device in the end, and otherwise the other device's does. The text that isn't in place is listed.
- *Is it there?* If one device deleted it and the other edited it, it is there and the deletion is listed. If both deleted it, it is gone.

This device's last state settles who wins, for every unsent entry. So undoing or redoing one of them later can't put an old text over the other device's unlisted.

From this follows:

- **Deleting a document says nothing about its texts.** A paragraph typed and then deleted with its document is listed if another device edited the same paragraph, and is in place if nobody else did.
- **Undoing a deletion that was already sent says only that the thing is there again.** What another device wrote in it since stays in place, and nothing is listed. Decision 13 put this device's older text on top instead, because it couldn't tell what both had in common. Now it can.
- **If both had written in what both deleted, both texts can be found:** one is what it last said, and the other is listed. A third device may still keep it.

**A settled conflict is a record too.** Each listed text is known by its words and the change it came from. Dismissing it or taking it marks that text and removes nothing, so two devices' lists combine by putting them together. The same words written by another change are another text. A settled text is listed again only if:

1. it was dismissed while the thing it is about was deleted, and that is back;
2. it was settled because it stood in place, and another device, which hadn't heard, has something else there;
3. a later combination leaves the same text of the same change out again.

**Known limits:**

- Now and then a dismissed conflict returns for none of these reasons, and sometimes a text is listed that its writer had already undone. Neither loses writing, so neither blocks sync (Sumeet, 2026-12-23). The three-device test counts the first kind and names the seeds (`countReturned` in `app/src/sync/combine/trial-checks.ts`).
- Undo works on one device's own changes, as it does without sync. If both devices deleted a passage and one had typed in it first, the other can undo its own deletion and get the passage as it had it. The typed text is in the log and in no list.
