# Glossary: history, versions and sync

The words Demiurge uses for what a world holds, how its past is kept, and how devices agree. Each entry says what the thing is, where it is stored, and what it is easily confused with. [History and versions](rebuild/history.md) and [Sync between devices](rebuild/sync.md) have the detail.

This page covers history, versions and sync only. Words for the story itself (beat, passage, scene, article) are in [the story model](rebuild/story-model.md).

## What a world holds

**World.** Everything one story project holds: all its records. One world is one IndexedDB database in the browser.

**Record.** One JSON object with an ID, such as a document, a scene, a character or a timeline. Records are kept in collections (`documents`, `storyRecords`, `worldEntries` and others). The record is the unit of storage.

**Document.** A record that holds prose: a title and an ordered list of blocks. A scene or a Wiki article is a separate record that points at its document.

**Block.** One paragraph of a document, with an ID that never changes. A block keeps its ID when it is moved, split from, or accepted out of AI text.

**Part.** The smallest piece of a record that history tracks: one block, the order of blocks, one field of a story record, one beat or alternative. `splitRecord` in `app/src/storage/change-log.ts` says what the parts of each kind of record are. The part is the unit of undo and of conflict.

**Request, agent session.** What was sent to a model, and what an agent did in a run. They belong to the whole world, not to a version. History links to them and never copies them.

## The past

**Change log** (the log). The ordered list of everything written to a world. It is the only history Demiurge keeps.

**Entry.** One save: one storage transaction. It lists the parts that changed, each with what it said before and after. It is named by `device` and `seq`. The entry is the unit of storage in the log.

**Change.** One thing somebody did: an agent run, a generation, a command, an undo, or a burst of typing. It is every entry with the same change ID, however many saves it took. It carries who made it and why. The change is what the writer sees, and what Undo takes back.

- *Not the same as an entry.* A change has one or many entries.
- *Not a patch.* A change means something only replayed in its place in the log. It cannot be applied in another order or carried to another version as itself. Bringing it across makes a new change there.

**Who, why.** Who made a change (`writer`, `agent`, `generation` or `app`) and what asked for it (a request, a session, a discussion, or the change it undoes).

**State.** Every record of a version at one point. A state is not stored, except at a start. It is worked out by replaying entries from the nearest start.

**Start.** An entry that stores a whole state with it. Replay begins from one. A new world, an import, an upgrade and a new version each make one.

**Moment.** A point in a version's history: "right after this entry". The app can show the world at any moment.

**Named moment.** A moment the writer gave a name to. It stores only where the moment is, and copies nothing.

**Replay.** Working out a state by applying entries in order to a start.

**Undo.** Taking back one change and keeping everything written since. Each part goes back only if it still says what the change left. An undo is a new change, so it can be undone. This is not the editor's Ctrl+Z, which works on keystrokes not yet saved.

**Restore.** Taking the whole world, a document or a paragraph back to a moment. It is written as one new change. Nothing is removed from the log.

## Versions

**Version.** Another copy of the whole world that the writer can work in beside the first, for example to try a different ending. It is stored as a name, a start holding the world as it was when the version began, and the entries made in it since. Elsewhere this is called a branch.

"Version" has other meanings in the app. This glossary uses it only in the sense above.

- *A version of a passage* is an **alternative**: another wording of one piece of text, kept in the world as a choice the writer still has. It is part of the work, not of history.
- *A format version* or `DB_VERSION` is the number of a file or database layout.

**Main.** The version every world has. Its ID is `main`. It is the only one that syncs today.

**Fork.** Starting a version from another, as it is now or as it was at a moment. The whole world is copied.

**Base.** What two versions last had in common, as a whole state. At first it is the start of the newer one. After a merge it is the version that was brought in, as it was then. It is *in doubt* once one of the two may no longer stand on it, as after a restore. The next merge then uses only what the bases agree on.

- *Not a start.* No version said it at that entry, so replay never uses it.
- *Not `WorldVersion.base`*, which is only the last entry of Main that a version has, as a `seq`. It counts Main's later changes in the question before Use as Main.

**Switch.** Opening another version. Only the open version's records are in the world's stores, so a switch swaps them.

**Parked.** A version that was open before and is not now has its records set aside whole, so that reopening it does not depend on replay.

**Use this version as Main.** Making Main say what a version says, as one change to Main. Today it replaces: nothing of Main's later work is kept, except conversations.

**Merge.** Bringing a version's changes into the one it was started from, or the other way, so that what each side changed since their base is kept. It is one change to the open version. Where both changed a part, the text brought in stays in place and the other becomes a conflict. In the app it is **Bring its changes in**.

**Bring one change across.** Making one change of another version in the open one, as a new change with an ID of its own, the same author and request, and a link to the one it came from. It is worked out as a merge is, from the other version before and after that change and the open version now. In the app it is **Bring into**, with the open version's name.

## Sync

**Device.** One browser profile. It has an ID, and numbers its own entries.

**`seq`.** An entry's number in its own device's log. It orders that device's entries and says nothing about another device's.

**Server.** The Cloudflare Worker and its database. It keeps every synced world's log and current records.

**Push.** A device's next entries, sent to the server with the records they changed.

**Revision.** The server's number for a push, counted up by one in each world. Revisions are the one order of the whole log across devices. Clocks order nothing.

**Pull.** Fetching every push after the revision a device last agreed with.

**Sent, unsent.** Whether the server has an entry. A sent entry is permanent. An unsent one can still be rewritten.

**Agreed revision, agreed records.** The newest revision whose changes are in a device's records, and the records as they were then. They are the base when a device combines.

**Combine.** What the device that syncs second does when both wrote while apart: a three-way comparison of the agreed records, the server's and its own, part by part. `app/src/sync/combine/` holds the rule.

**Rebase.** Rewriting a device's unsent entries so that they follow what arrived from the server. They keep their names, times and authors.

**Conflict.** A part that both devices, or both versions of a merge, changed. One text stays in place, and the other is kept in a conflict record and listed until the writer takes it or dismisses it.

**Deleted record.** In the agreed records and on the server, a deleted record is marked and keeps what it last said, so that a deletion can be combined like any other change. The app itself never sees one.

## Words from other systems

These appear in design discussions and are not names of things in the code.

**Version-based.** A way of keeping history that stores states and works out the differences. Git works this way.

**Change-based** (patch-based). A way that stores changes and works out the states, where a change can be applied in any order its dependencies allow. Pijul and Darcs work this way.

**Three-way merge.** Combining two states by comparing each with the state they both came from.

**Fingerprint** (digest, hash). A short value worked out from content, equal when the content is equal. `hashRecord` and `stateDigest` make them.
