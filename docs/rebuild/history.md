# History and worldlines

Every save is kept, so a writer can look at the world as it was at any moment, go back to it, or try a different direction beside it. To try a new ending that changes a character's motives, start another worldline, which is another copy of the whole world. To compare two ways of writing one paragraph, use **Outline** in the editor: those alternatives travel with the world.

## Working and recovering

1. Open **Worldlines**, the branch icon at the foot of the sidebar. The check marks the worldline you are writing in. Choosing another one shows it, and your work stays open.
2. **Changes** lists what was done to that worldline, by day and by who did it. **Only the agent's** leaves the rest out. Open a change to see what it did and to undo it alone.
3. **See the world then** shows everything as it was right after that change. From there you can name the moment, compare it with now, start another worldline from it, or **Restore this moment**.
4. **New worldline** starts a worldline from the world as it is now. **Switch to this worldline** reopens the workspace on it. Finish generation and save unfinished fields first; the switch is refused until you have.
5. **Use this worldline as Prime** makes Prime say what the worldline says now. It first says how often Prime has changed since the two were last the same.

Restoring a moment and using a worldline as Prime are each one change. **Undo** on its row brings back what was there before, and keeps whatever you have written since. Neither takes away a discussion, a stored request or an agent session, because those are what was said and asked, and text may still name them.

**To join two worldlines that both moved on**, open the one that should gain the other's changes, choose the other under Worldlines, and press **Bring its changes in…**. It works between a worldline and the one it was started from, either way. Everything each wrote is kept. Where both changed the same text, the one brought in goes in place and the other is listed under **Settings → Worlds**, where you choose. It is one change with one Undo, and the worldline you brought in stays as it is. A worldline from before Demiurge kept what worldlines began with can't be joined this way, and says so.

The demo is kept in memory and has one worldline. Changing worldlines needs the browser's writer lock, so a second tab can only read.

## Backups

Browser storage can be cleared or evicted, so keep a copy somewhere else. **Settings → Worlds → Export as JSON** saves the world with the history of every worldline, archived ones included. That history can hold text you have since deleted. Turn off **Include the history in the backup** for a file you mean to share: it then has only the worldline that is open. Prompts and discussions are in both. Provider settings, keys and open tabs are in neither.

**Import JSON…** always makes a separate world. With history, it has every worldline, every named moment and every change, and undo works on all of them. Without, it starts a history of its own.

A file with history has format version 8, or 9 once two worldlines have been merged, because an older build would refuse what a merge leaves. A file without one keeps the number its contents need, 3 to 7, so older builds still read it. `app/src/storage/world-file.ts` says what each number means, and `history-file.ts` checks a history before anything is written. The lookup indexes are left out to keep the file small, and a restore works them out again. If a file's log doesn't lead to its records, as in one edited by hand, the records win and the history goes on from them.

## Worldlines

`app/src/storage/versions.ts` has the types and the logic, and `indexeddb-versions.ts` stores them. `storage.versions` is the way in.

**A worldline is what the log's entries say of it.** The code and the stored records call it a version (`WorldVersion`), and Prime's stored name is "Main": `displayWorldlineName` says what to show. Its own record adds only what no entry does: the name, whether it is archived, an old proposal's note, and `base`. `base` is the last entry of Prime whose changes the worldline has, and Prime's later changes are counted from there. Prime's ID is `main` in every world, and a worldline's ID never changes.

**A named moment** is the ID of a change, its worldline and a `seq`. It copies nothing from the log.

**Only the open worldline's records are in the world's stores.** The rest is rebuilt from the log. The worldline that was open before is also set aside exactly as it was left, because it can hold changes from another device that this device's log doesn't have.

**Switching** happens on a new page, before any editor or agent has the world. The dialog leaves a one-time ticket in `sessionStorage` that says what to do and where the log stood. Startup spends it under the writer lock (`app/src/app/history-session.ts`). If anything was written in between, nothing is switched and the page says so. Using a worldline as Prime from inside another worldline opens Prime and changes it in the same step.

**Restoring and using a worldline as Prime** are in `app/src/undo/world.ts`:

- What the world should be is read from the log in the step that writes, so nothing can be written between the two. Both go through the queues and the single transaction that undo uses, and through `Workspace.writeOutside`, since documents may be open.
- The change has an ID under `world/`. `undoChange` takes it back part by part like any other, except that text in Trash goes back too, because the change moved whole documents in and out of Trash itself.
- No passage is left naming a block that isn't in its document. `readingsBack` in `undo/passages.ts` closes a passage with no version in the text, by the rule `passagesLost` applies to an agent's edit. After a restore, the alternatives made since are kept. After Use as Prime, Prime has the worldline's.
- Prime gains the worldline's conversations. One Prime lacks is added, and one that only went on in the worldline goes on in Prime. One that went on in both is added beside Prime's under the worldline's name, and a new question there starts a session of its own.

**Merging** is `mergeVersion` in `app/src/undo/merge.ts`. It is what sync does for two devices that wrote apart ([Combining](sync.md#combining)), with the worldline brought in as the device that combines, so its text stays in place where both changed one:

- It changes the open worldline, in one `edit` with an ID under `world/`, which `undoChange` takes back like the two above. The conflicts are the records sync writes, and the same screen settles them, in a world that doesn't sync too.
- Undoing it puts back the text it wrote over and leaves that listed. So a text can be in place and listed at once, and dismissing that listing refuses nothing. Whatever then goes back over the text, and isn't an ordinary edit or the undoing of one, lists it again (`listAgain` in `undo/undo.ts`): a restore of the world, a document or a paragraph, Use as Prime, and undoing or redoing any of these or a merge. For the same reason an undo ends a listing again only if its text is back in place (`endsAgain`): when somebody has written over the paragraph since, the text stays listed.
- Conversations are added to as for Use as Prime and never combined. Model settings, requests and agent sessions aren't touched.
- A result the app couldn't load is refused, and nothing is written.

**The base** is what the two worldlines last had in common. At first it is the start of the newer one. After a merge it is the worldline that was brought in, as it was then. After Use as Prime it is what Prime then says. Conflict records are left out of that: Use as Prime settles none in either, so their base stays as it was, with the texts that both had settled by then (`withSettledByBoth` in `undo/agreed.ts`).

- The list is `bases` in the record of the worldline that was started from the other, whichever of the two was changed. Each state is in `historyStates` under `["base", <change>]`. It is not a start: replay never reads it, a rebase leaves it alone, and since its key has no device ID, a new device ID leaves it alone too.
- **A base is sure only while both worldlines stand on it.** `app/src/undo/bases.ts` decides, for every kind of change, and puts a base in doubt unless the change is known to be safe.
- An ordinary edit, and undoing one, leave the bases sure: they come after the base, and the next merge carries them. Bringing one change across is such an edit. Undoing or redoing that isn't ([Bringing one change across](#bringing-one-change-across)).
- Every other change puts in doubt the bases set since the moment it reaches back to, of every pair the changed worldline is in, as the one started or the one it was started from. Those are a restore of the world, a document or a paragraph, putting back a text an undo had left, Use as Prime, and undoing or redoing any of these, a merge or a change brought across. It reaches all the way when that moment is another worldline's or isn't known, and when the change takes away something the moment had, as a passage it closes. Use as Prime reaches all the way too, and then sets a base of its own.
- What a worldline began with is in doubt in the same way (`startInDoubt`), as when Prime goes back to before the worldline was started. A worldline started from a past moment begins in doubt when its source has gone back since then. In a world that syncs, any going back that another device ever sent counts, as this device's log doesn't say when it arrived.
- What sync brings from another device puts every base of the open worldline in doubt, unless all of it is ordinary edits, undone edits and merges (`reachOfReceived`). It can't be compared with this device's own log how far another device went back.
- **With a base in doubt, a merge goes by what the bases agree on** (`undo/agreed.ts`): the newest sure one, or the start, and every one in doubt after it. A part they differ on has no base. If both worldlines have it and differ, the one brought in goes in place and the other is listed. If only one has it, it stays. A listed text that one worldline settled and the other still lists stays listed. One that was dismissed because its paragraph was gone counts as listed in a worldline that has the paragraph. With the start in doubt, and no sure base since, no part has a base.
- No single state would do. Say a paragraph is deleted in Prime, Prime is merged into a worldline, and Prime is restored to before the deletion. By the older base the worldline deleted the paragraph, and the next merge would take it from Prime again. By the newer one, what a merge had brought to a worldline that then went back would look deleted there.
- A list, as the paragraphs of a document or the scene order, agrees on the items all the bases have and say alike, in the oldest one's order. A record whose content can't be compared part by part is left out unless they say the same. The alternatives of a passage are left out with the passage, and fields that mean nothing apart, as a scene's book and chapter, are compared as one.
- A merge that completes sets a new sure base, and the ones before it no longer count. Doing an undone merge again doesn't make its base sure.
- Every base is kept with its state, in doubt or not: a later change can put the newest in doubt, and the ones before it are compared again. [What it costs](#what-it-costs) has the size.
- A new kind of change in `app/src/undo/` that puts an older state back has to be named in `REACHING` in `storage/versions.ts`, or it doesn't compile.

`app/src/undo/merge-trial.ts` runs Prime, a worldline of it and a worldline of that one through random edits, merges, single changes brought across, undos and restores, and looks for every text afterwards. In every other run the worldlines start only shortly before they first meet, so that a restore can go back past their start. `bun run check` makes a short run. After a change to the rule or to which base counts, make long ones with `bun scripts/merge-trial.ts <rule|IndexedDB> <first seed> <seeds> <steps> [deletions|restores|dismissals]`.

Known limits: a conversation that went on in both worldlines is copied again when they are merged back and forth, and undoing a merge can leave a conflict listed whose texts now say the same. A worldline started from a past moment loses what its source has deleted since, once the source is merged into it: an ordinary deletion is a change like any other. A listed text can also be offered again after it was settled. If one worldline settles it, by taking or dismissing it, and then deletes the page it is in, and what both began with had that text in place, merging can list it once more. It does so also where the worldline had other words there by then, since a merge compares states and doesn't know what stood on the page last (seed 210063 of the trial's rule, with deletions). It may be a text that a third worldline still relies on finding listed, so it is offered again and not left out. Sync does the same for two devices.

A base in doubt has a price, paid so that no text goes unlisted:

- The next merge lists more. It lists every part that the bases and the two worldlines differ on, with the older text where only one of them had changed it. Merging, undoing that and merging again lists what the merge writes over.
- The older text can be the one in place, with the newer listed, since the one brought in always wins.
- A paragraph deleted on purpose can come back once, and so can a listed text that was settled.
- The states of bases in doubt stay stored, as every base's does.

### Bringing one change across

`bringChange` in `app/src/undo/bring.ts` takes one change of any other worldline, such as one agent turn of five, and makes it in the open worldline. The source isn't changed. In the app it is **Bring into “<the open worldline>”**, on a change in Worldlines.

- **It is a merge of three states**, with the construction a merge uses: the source as it was before the change, the source with the change alone, and the open worldline now. The change goes in place where the two clash, and what it wrote over is listed with the other conflicts.
- **The change is taken whole and alone.** When others wrote between two of its entries, each part of it is brought onto the parts before it, so what the others wrote stays out unless the change went on to write in it.
- **It becomes a new change**, `brought/<id>/<the change it was>`, with the same author, label and `why`. `why.fromVersion` and `why.fromChange` say where it came from, and the lists say it in the title: "Edited, from “Darker”". `madeAs` gives back the ID it was made under, which is how the agent's mark and the request behind a text are found for it.
- **A brought change, brought onward, is the first one again.** The copy's own "before" is what it wrote over, which the change never meant to replace. So `originalOf` follows the link and brings the change from the worldline it was made in, and `why` names that worldline too. Bringing it back there is refused: it is already there, or was undone there and Redo is beside it.
- **Undo works as on any change.** Each of the two has its own undos, undo reports and dismissed marks, so taking one back leaves the other.
- **The list of conflicts is only added to.** What the change itself had listed in its worldline stays listed there, and comes with a merge like the rest of that worldline's list. No text of the open worldline goes off its list.
- **Conversations** follow the rule of a merge, for the ones the change belongs to: those it wrote in, the one it names, and the one its agent was answering. Model settings, requests and agent sessions aren't touched.

It is refused, with the reason and with nothing written, when:

- it is a start, a switch, a merge, a restore, Use as Prime or an older text put back, or undoes one of these or a change brought across. Undoing an ordinary edit can be brought;
- the app made it for its own records;
- this device's log can't tell what was there before it, as when another device's changes came in between;
- it was itself brought from another worldline, and this device's log doesn't have the change it is a copy of;
- the result would name something that isn't there, or couldn't be loaded. That is so when it builds on another change that wasn't brought.

**Bringing a change leaves the bases sure, and undoing or redoing that doesn't.** Bringing one is an edit made after the base, and a merge afterwards finds the same text in both worldlines. Undoing it is another matter once the two have merged. Say a paragraph of worldline V is brought into Prime, Prime is merged into V, and the change is undone in Prime. By the new base, Prime has deleted the paragraph, and the next merge would take it from V, whose own writing it is. So `reaches` in `storage/versions.ts` names it with the undoing of a merge, and the bases set since the change was brought go in doubt.

Known limits:

- A paragraph that was brought across and then edited in one of the two is listed at the next merge, because the base has neither. Deleted in one of the two, it comes back.
- Bringing a deletion makes it the open worldline's own. Undoing it in the source doesn't take it back here, and a later merge can carry it to the source.
- Bringing the same change again writes nothing, with one exception: where the open worldline had some of the same new items in another order, the second time can put them in the change's order.
- In a world that syncs, the first change made here to a document or record after another device's change to it arrived can't be brought, and neither can a later one to a paragraph that arrived so, until that paragraph has been changed here once. The log that a worldline is replayed from has only this device's changes. For someone who writes one scene on two devices in turns that is about one change for each scene and each switch, and nearly every change while both write in it at once. In a world that doesn't sync it doesn't happen.
- When a turn writes something, the writer edits it, and the same turn then deletes it, the turn's draft is brought and not the deletion. Nothing of the open worldline is lost.
- A worldline began with everything its source had, so a change made in the source before that is offered too. Bringing it puts it in place again where the worldline has changed it since, with that listed, and otherwise writes nothing.

**Worlds from before this.** Worldlines used to live in Git, inside the browser's storage. Step 13 of the upgrade reads Git's list once and gives a record to each worldline the log had met: the one that was open, and any switched to since recording began. The other worldlines, and all checkpoints, are no longer shown, and Worldlines says so once. If Prime was one of those, the worldline that was open becomes Prime. The step deletes nothing.

**Removing what older builds kept.** After a world has opened in the tab that may write, `clearOldHistory` (`app/src/app/old-history.ts`) removes what nothing reads any more:

- Git's objects, its list of worldlines (`refs`), its record of the open worldline (`working`) and the Recovery list, and the copies of documents that builds before the log took. These go as they are, not as changes to the world. Git's list goes only once step 13 has read it. The `creationToken` beside them stays: it is what stops a new world from opening another one's storage.
- The replaced text that the regeneration archive stored: `replaces.content`, and the archived copies of output. A record that says which request wrote a text keeps that. This one is a recorded change to the world, "Removed old copies of regenerated text", so what the log had already recorded of that text stays in the log.

It is done on open and not in an upgrade step, because an upgrade that fails keeps the world shut, and because an upgrade also runs in a read-only tab. One that fails or stops halfway changes nothing the app reads, and the next open finishes it. The emptied stores stay in the schema.

## The change log

Every write to a world is also recorded as a change: who made it, what asked for it, and what each part said before and after. The line under an agent's turn shows a change from it and can take it back ([Undoing a change](#undoing-a-change)). [Worldlines](#worldlines), a document's History and the agent's mark all read it.

The format and the logic both adapters share are in `app/src/storage/change-log.ts`. `indexeddb-history.ts` and `memory-history.ts` store it. Recording happens inside the write's own transaction, so a record and its history land together or not at all.

### Saying who made a change

Wrap the storage: `recordedAs(storage, origin)` in `app/src/storage/origin.ts` gives an adapter whose writes are recorded as `origin`. The wrapper nearest the write wins. A write that names nobody is the app's.

| `who` | What it covers | Links to |
|---|---|---|
| `writer` | Typing, and commands such as `renameActor` or `acceptGeneration`, named by `label` | The request, when accepting its text |
| `agent` | A run of a session, an accepted proposal, applied bookkeeping | The session, or for bookkeeping the receipt saved with it |
| `generation` | Text a model wrote into a scene or a story tree | The request |
| `app` | Repairs, migrations and anything unnamed | |

An open document's save can hold several people's work. `document-session.ts` splits it: while a generation streams, its segment is recorded as the generation's and the rest as the writer's. Code that changes an open document for a command calls `mark()` first, so typing not yet saved stays separate.

A regeneration is one change, `generation:<new segment ID>`. It holds the new segment, its provenance and the alternative that keeps the earlier text. Its first save is made as it starts, before any text arrives, so the earlier text is never only in memory. Undoing that change puts all of it back.

### Entries and changes

An **entry** is one storage transaction. It is never removed, and it is permanent once it is on the server. `device` and `seq` name it. Until sync has sent it, two things can still change it ([sync](sync.md)). It says different differences once another device's changes have gone in before it, and it can be left with none. It gets a new name when a copied browser profile turns out to use the same one. An entry also holds the time, the worldline, the parts of each record that changed, and the keys of any requests or session records written with it.

A **change** is every entry with the same change ID: one thing somebody did. An agent run is one change however many steps it takes, through failures, stops and resumes. Typing in one open document is one change until the writer pauses for a minute, five minutes pass, the document closes or someone else changes it.

Entries are in the order that device committed them. Don't compare the `seq` or times of two devices' entries. In a world that syncs, the order of the whole log is the order of the server's revisions, which `storage.sync.revisions()` lists.

`splitRecord` says what the parts are:

| Record | Parts |
|---|---|
| Document | The title, the block order, each block, and the blocks each AI segment holds. A block has the same part inside a segment and outside it, so its history goes on after acceptance |
| Story, tree and talk records | Each field |
| Passage beats and alternatives | Each assignment or alternative, and each beat that is still kept there ("Beats", below) |
| Anything else | The whole record |

Two kinds of entry are not edits. A **start** holds a worldline's whole state, as it was when the log first met it: a new or imported world, an upgrade, or a switch to a worldline it hadn't recorded. A worldline started by the writer begins with one too. A **checkout** records a switch to a worldline the log knows, as `switchVersion`. In older logs it can also be `restoreVersion`, `adoptVersion` or `restoreActivity`, from when worldlines ran on Git.

Stored requests and agent sessions are linked and never copied. One that another device wrote is fetched when it is opened ([sync](sync.md), "Requests and sessions"). A link this device wrote must lead to a record the world stores, since entries are never removed; `brokenLinks` in `app/src/test/change-log.ts` checks it in tests. A write that changes nothing is not recorded.

### Beats

A scene's beats are story records: each beat is `beat/<scene>/<beat>`, and `Scene.beats` is their order. Which paragraph belongs to which beat stays in the annotation `passage-beats:<document>`. So one change to a beat can touch three collections, and it is written in one batch: one change, with one Undo and one Redo. That is also so for Ctrl+Z after a reorder, which saves the paragraphs and `Scene.beats` together.

Beats used to be in that annotation too. `app/src/story/beats-migration.ts` has the one way they become records:

- Reading shows them as the scene's beats, and writes nothing.
- The first write that changes one of a scene's beats, or makes another record name one, moves all of them, in its own batch, and leaves `beats: []` beside the assignments. An edit to the prose or to another field of the scene leaves them where they are.
- So **a beat still in a scene's annotation is one that nobody has moved or deleted**. Whatever puts an annotation's older beats back into a world with the records would break that, and bring deleted beats back. Undo, `putBack` and combining therefore take an older change to those beats as the same change to the records (`app/src/undo/beats.ts`, `app/src/sync/combine/beats.ts`), and nothing has to remember which beats were deleted.
- **They stay the scene's when it is linked to another document.** The emptied annotation says which scene has them (`movedTo`), so an older change to them finds that scene, and not whichever is linked by then.
- A scene that already has beats takes none from another document it is linked to. Those stay in that document's annotation, out of sight, and show again when the scene is unlinked from it.
- Undoing the change that moved them takes back what the writer did, and leaves them moved. Taking the whole world back to a moment before the move gives the annotation its beats back and removes the records, both in one change.
- A document that is no scene's, such as an article, has no scene to give its beats to. They stay in its annotation.

History names a beat under its scene and says nothing of the move.

### Reading it

`storage.history` answers from indexes, without loading the whole log. It lists what this device wrote. What sync brought from others is read with `storage.sync` until `worldcrafter-m2op`.

- `changes({ document, block, before, limit })` lists changes, newest first, a page at a time.
- `entries(change)` gives one change's entries.
- `worldAt({ version, seq })` rebuilds a worldline as it was after an entry.
- `recordAt(entry, collection, key)` rebuilds one record as it was, reading only the entries that touched it.

### Undoing a change

`undoChange` in `app/src/undo/undo.ts` takes back any one change and keeps everything written since. It goes part by part, with the parts of the table above. A part goes back only if it still says what the change left. Otherwise what is newer stays, and the result lists the part with its older text and why it stayed:

| Reason | What it means |
|---|---|
| `changed` | It was changed again since |
| `removed` | It is gone, so there is nothing to put the older text in |
| `needed` | The change made it, and something written since uses it |
| `missing` | It would point at something that is gone |
| `trashed` | Its writing is in Trash |
| `unreadable` | Without it the app couldn't read the result |

- **Where blocks go.** A paragraph that comes back goes beside a neighbour it had. Blocks the change moved go back unless someone has moved them since.
- **Orders.** The order of paragraphs, scenes, beats (`Scene.beats`) or alternatives is a part of its own. One that was changed again stays and is listed like a text.
- **What later work names.** `RULES` in `references.ts` says what every field of a story record that could hold an ID is. It is checked against the record types, so adding such a field without classifying it fails the type check.
- **What the story needs.** The story that would result is checked by the rules every story edit passes. Whatever would break it stays.
- **One write.** The decision and the write are one step, in the queues every other command waits in, and everything goes in one storage transaction. A failure changes nothing.
- **Passages keep their text.** When the writer has made versions of a paragraph since, undoing the change that wrote it leaves that paragraph, as "something written since uses it". A passage that undo would bring back without its text stays closed. What was so before the change is left so, as when the writer had deleted the paragraph.
- **Text that stays keeps its link.** When somebody has written since in a text the change made, the whole text stays, and so does the link from its article or scene. The notes that text was made of stay cleared with it, since the text says them now. What else the change did to the record still goes back.
- **What undo leaves alone.** Requests, agent sessions and conversations stay as they were said.

An undo is a change of its own, `undo/<n>/<change>`, whose `why.undoes` names the change it took back. So the log alone says whether a change is undone, undoing an undo is a redo, and undoing the same change twice writes nothing the second time. What stayed is saved with the undo, in an agent record under `undo-reports/`: which parts and why, but never what they said. An entry can be rewritten until a server has it, so nothing here keeps a copy of one. Everything finds a change by its ID and reads the log when it needs the text.

`putBack` puts one of those older texts back over the newer one, as another change:

- An order goes back for the items still there. Whatever was added since stays, in its place.
- A paragraph that is gone goes back into its AI text, or where that stood if it is gone too.

`app/src/undo/describe.ts` puts a change into words, and `app/src/app/undo.ts` with `run-change.tsx` shows them under the agent's turn ("Topic sheet" in `DESIGN.md`).

### The agent's mark

A paragraph an agent last wrote has a mark beside it (decision 11 of mission `worldcrafter-cele`; "The Agent's Mark" in `DESIGN.md`). Nothing in the document says so. `app/src/undo/agent-marks.ts` works it out from the log: for each block, every change an agent's run made and what the block said after it. It reads every worldline's changes, because the log lists a change only in the worldline it was made in, and a worldline started later, or Prime after using one, has the paragraph too. The mark shows while the block says what one of them left, and leads to the newest that did. So it goes when the writer edits the paragraph or the change is undone, and comes back with a redo.

Dismissing one is a decision of the writer's, so it is stored: an agent record under `agent-marks/<document>/`, naming the document, the block and the change ID. It holds no text, no entry ID and no `seq`, so it still fits if the entry is rewritten or arrives from another device. Agent records belong to the whole world, so a dismissal holds in every worldline, after a restore, and in a world made from a file with history. A later change by an agent to the same block has another change ID, and its mark shows.

### A document's history

`app/src/app/document-history.ts` turns the log into the History page. It keeps nothing: each page of the list, each text and each wording is read when it is shown, and changes are found by their ID.

- **A row is a change.** Typing that generated text ran through is several changes in the log, and one row where they are next to each other. A change is named by its `label` when `COMMANDS` words it, and otherwise only by who made it. That matters for a command that undoes another by hand, as the story tree page does: the log can't tell, so the list mustn't claim to. A generation that takes away another AI segment is "Regenerated AI text".
- **A scene or an article goes by its record's name.** The document's own title is left over from when it was made, so neither the text of a moment nor a row's detail mentions it. Only a loose document has its title in its history. `linkedName` finds the record, also in Trash, and for a document that is gone the deletion itself says whether its scene or article went with it.
- **Marks are the change's own.** The text is `recordAt` of the change's last entry. What it is compared with is each part's `before`, not the text one entry earlier, so what someone else wrote in the middle of an agent's run isn't shown as the run's.
- **A paragraph is its block ID.** Its wordings are the entries that wrote `block:<id>`, so they go on through a split, a join, a move and out of an AI segment. A paragraph that got a new ID starts a new history.
- **The request behind a wording** is the change's `why`, or for an agent's run its turn. A version of a passage the writer switched to names its own request; one from before versions did leads to the change that made it. A wording that comes back is still the one the request wrote. The other worldlines are searched too, because a worldline started later, and Prime after using one, has the words but not the change that wrote them.
- **Deleted documents** are found by reading the changes that aren't typing. Trash does it after showing its rows.

`restoreMoment` in `undo.ts` takes a document or one paragraph back to a moment, through the same queues, checks and single write as undo and `putBack`:

- The whole text goes back. A title goes back only with a loose document, since a scene's or article's name belongs to its story record.
- A paragraph that comes back gets its beat back, if that beat still exists. So does one that an Undo puts back on a beat; if the beat is gone, it stays on the one it is on, and that is listed. AI text that comes back is waiting to be accepted again, with the record of its request.
- Each passage points at the version that is in the text again. One with no version in that text, as from before a regenerated text was first written, is closed: there is nothing to choose for. Undo brings it back, and so does restoring a later moment that had it. That also brings back a passage the writer closed since, because the log can't tell what they would want and a version too many is easier to discard than to find. No beat is removed, and no version of a passage that stays.
- So after a restore of the whole text, no passage names a block that isn't in it (`undo/passages.ts`). Putting back one paragraph takes nothing out, so it leaves the passages as they are. An agent's edit that deletes all of a passage's text closes it too ("Editing prose" in `story-agent.md`).
- Writing in Trash or deleted is refused.

With 5,000 changes to a scene of 200 paragraphs, `bun run check:history` measured 72 to 90 ms to open the list and 281 to 399 ms to show the newest text, on 2026-12-23 and the desktop below.

### Writing under an open editor

Anything that writes a document in storage without going through its editor uses `Workspace.writeOutside`. Undo and the agent's `editProse` do, and so should any later command that edits prose from outside. Without it, an open editor would save its older copy over the result.

1. The documents about to be written stop loading, and those already loading finish first. The caller's `ready` check can still say no, with a reason.
2. Each open session is held. Its editor takes no more input, and what it has is saved. If text is generating in it, or the save fails, nothing is written and every session is released.
3. The caller decides and writes in one step. If it finds it must reach a document that isn't held, it writes nothing and returns `unheld` with the documents it needs. They are held too, and it is asked again.
4. Each open session shows what was written: the text, the title, and the beats, alternatives and provenance kept in memory. The next save has nothing new in it and records nothing. Documents that are gone or in Trash have their tabs closed.
5. The sessions are released. What was typed meanwhile goes in where the caret was then.

The caret stays in its text while that text survives. The editor's own undo stack is cleared, because its steps refer to blocks that may have moved or gone, so Ctrl+Z reaches only what was typed after.

Never call it from inside the story queue: saving a session waits in that queue.

A story command isn't written under held editors. When it changes the beats of a document's scene, or which scene that is, storage tells the workspace afterwards (`watchBeats` in `app/src/story/store.ts`), and an open session is held only to show it (`Workspace.refreshBeats`). While text generates in it, that waits for its next save. A save made before then loses nothing, because an editor saves what it changed since its last save, for beats and for the paragraphs on them alike.

If the beats can't be read, the editor keeps those it had, and its next save asks again.

### What it costs

`bun run measure:history` measures this in headless Chrome, over the real storage. It writes three whole days from a year of heavy writing and multiplies their average by 300. Each day has 2,000 new words, 40 paragraphs gone back over and 10 edits to story records, in about 290 saves. By the end the world holds 290 scenes and 100 story records.

A year of writing adds 118 MB to the log. The Git checkpoints and document snapshots it replaced took 314 MB for the same year. These are the bytes the app stores, before any compression by the browser. A start adds one copy of the worldline's records on top, about 4 MB at the end of that year for each worldline the log meets. Each merge keeps another copy as its [base](#worldlines), 3.7 MB at the same point.

| Saving a scene, median | Before the log (`2d6935f1`) | With it |
|---|---|---|
| 2,000 words | 0.5 ms | 1.4 ms |
| 10,000 words | 0.7 ms | 2.1 ms |

Figures from 2026-12-22, on a 12-core Linux desktop.

With 5,000 changes over a year to 100 scenes of 40 paragraphs, `bun run check:versions` measured 103 ms to open Worldlines, 110 ms to narrow it to the agent's changes, 55 ms to show an old moment and 142 ms to make a backup with history, of 6.7 MB. That was on 2026-12-23, on the same desktop. Bringing all 5,000 changes into another worldline took 705 ms the day after.
