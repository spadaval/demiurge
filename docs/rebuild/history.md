# World versions

To try a new ending that changes a character's motives, fork the whole World. To compare two ways of writing one paragraph, use **Outline & versions** in the editor. The readings of that paragraph travel with the World.

## Working and recovering

1. Open **Versions** in the sidebar’s workspace controls, beside Settings. The check mark identifies the version you are writing in. Selecting another version lets you inspect it while your current work stays open.
2. Choose **New version** for a copy of the current checkpoint, or **New version** beside an older one. Choose **Switch version** and confirm to reopen the workspace there. Finish generation and save pending edits first. A reload closes unsaved form fields.
3. Use **Propose to Main** and describe why the change works. The proposal follows later checkpoints on that version. Switch to Main, select the proposal and choose **Compare with current**. Expand a changed record to inspect both versions.
4. **Adopt proposal** takes the whole version. Demiurge checks that Main still matches the starting point, except for automatic recovery snapshots. It retains both histories as parents. If both sides changed, compare and carry ideas across by hand. No text merge runs.

**Restore** beside a checkpoint copies its contents into a new checkpoint. **Activity → Restore** returns the entire version list, current version and proposal states to an earlier point. This can hide versions created since that point. Later activity remains available, so another restore can bring them back. Archiving a version keeps its contents.

Switching, restoring and adopting change the story, the manuscript and its discussions. They never remove a stored request or an agent session, because those say where text came from. A discussion brought back to an earlier point goes on in a session of its own if the old one has moved past it. A story proposal keeps the state it reached: one already applied can't be applied again in an earlier checkpoint.

A writer tab checks for saved changes every minute while visible, outside Versions and idle from generation. Opening Versions also checkpoints saved changes. **Name checkpoint** records a milestone even if the text is unchanged. Ordinary editor autosave continues between checkpoints. The demo uses temporary storage and has no World versions. Opening Versions requires the browser's exclusive writer lock.

## Backups and external editing

Browser storage can be cleared or evicted. Download a copy to another location. **Settings → Export as JSON** saves the current World. **Versions → Export Git bundle** includes all current versions, including archived work, and all history reachable from them. An earlier version might contain material you have since removed. Bundles include prompts, discussions and recovery snapshots. They omit provider settings, API key configuration, open tabs and the local Activity log. Anything typed into a document or prompt is part of the work.

**Import versions** adds every incoming branch as a new version, including the incoming Main. The existing Main stays in place. Select an imported version and switch to it to resume work. Imports accept complete Git v2 bundles with SHA-1 objects. The browser limits input to 128 MiB, 250,000 packed objects and 1,000 branches. Pack processing and validation run locally in memory. Only use trusted bundles. A Git checksum detects corruption and cannot verify who sent you the file.

An external editor or coding agent can work from a bundle exported while on Main. With the download saved as `world.bundle`, run

```sh
git clone world.bundle manuscript
cd manuscript
git switch -c alternate-ending
git log --oneline --all
```

Edit a prose leaf in an existing file under `documents/`. Keep record IDs, block IDs, references and file paths intact. Inspect the changes and send back a complete branch.

```sh
git diff
git add documents
git commit -m "Let the witness return"
git bundle create --version=2 ../ending.bundle alternate-ending
```

Use **Import versions** on `ending.bundle`. Demiurge looks for the nearest shared commit in Main’s history when a native Git branch has no draft metadata. Recovery snapshots and checkpoints with unchanged content still allow adoption. If Main has changed since that commit, you can compare both versions and carry over ideas by hand. Every reachable commit must be a valid World. Keep notes, scripts and unrelated files outside this repository. There is no watched directory, remote push or automatic sync.

## Storage and concurrency

[Jujutsu's concurrency design](https://docs.jj-vcs.dev/latest/technical/concurrency/) records changes to the repository view separately from the commits themselves. Its [backend glossary](https://docs.jj-vcs.dev/latest/glossary/#backend) identifies Git as the production-ready built-in commit backend. A native content store could share records across versions too. Git objects let ordinary Git and external tools read the same history without reconstructing parentage and file identities on export.

Demiurge stores the working records, immutable Git objects and an independent operation journal in the same IndexedDB database. Schema version 6 adds two stores. The first checkpoint captures existing records on Main. Each Git tree contains a `world.json` format marker and one directory per populated collection. Each record has a stable filename derived from its key. Forking creates a version pointer. Checkpointing scans the current records and reuses unchanged blobs. There is no Git executable, working directory or Jujutsu process in the web app.

Each operation records the resulting draft catalog and the previous operation ID. The browser checks both the operation ID and a token changed by every ordinary write in the transaction that publishes the result. A checkout runs at startup under the writer lock, before editors or agents start. A stale request fails without replacing work. This is single-writer concurrency. It does not reconcile two independent operation logs.

The bundle exposes `refs/heads/main` and `refs/heads/drafts/<id>`. A separate `refs/demiurge/catalog` blob carries draft labels and proposal notes. Ordinary clones only need the branches. Activity can retain objects no longer reachable from the current drafts. There is no automatic pruning yet. Large histories increase storage and export costs.

Story v1 checkpoints and bundles remain readable after the book/chapter migration. Validation and reads never persist migration. A restored working copy writes the v2 marker, membership and container records together on writer preparation or its first successful edit. Container migration alone keeps JSON and checkpoint manifests at v3. See [Durable books and chapters](manuscript-containers.md).

JSON backups and new Git checkpoints use v4 when a Scratchpad owner or its marked document is present. Any Trash marker requires v5, including in a world with a Scratchpad. Earlier apps could otherwise open removed prose through an ordinary document link. The marker, its owner and the full prose travel together. After the last restore the next backup can use v3 or v4 again. A bundle may mix v3, v4 and v5 checkpoints. Each checkout validates records against its own manifest. Existing objects stay unchanged.

A world with story trees needs v7, whatever else it holds. Without them, backups and checkpoints leave the collection out and keep the bytes they had before. See [Story trees](story-trees.md).

## The change log

Every write to a world is also recorded as a change: who made it, what asked for it, and what each part said before and after. The line under an agent's turn shows a change from it and can take it back ([Undoing a change](#undoing-a-change)). It is also the base for paragraph history and versions without Git (mission `worldcrafter-cele`), and until those land it runs beside the checkpoints and snapshots above.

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

An **entry** is one storage transaction. It is never removed, and once another device could have it, it never changes. `device` and `seq` name it. Only an entry that sync hasn't sent yet can get a new name, when a copied browser profile turns out to use the same one ([sync](sync.md)). An entry also holds the time, the version of the world, the parts of each record that changed, and the keys of any requests or session records written with it.

A **change** is every entry with the same change ID: one thing somebody did. An agent run is one change however many steps it takes, through failures, stops and resumes. Typing in one open document is one change until the writer pauses for a minute, five minutes pass, the document closes or someone else changes it.

Entries are in the order that device committed them. Don't compare the `seq` or times of two devices' entries. In a world that syncs, the order of the whole log is the order of the server's revisions, which `storage.sync.revisions()` lists.

`splitRecord` says what the parts are:

| Record | Parts |
|---|---|
| Document | The title, the block order, each block, and the blocks each AI segment holds. A block has the same part inside a segment and outside it, so its history goes on after acceptance |
| Story, tree and talk records | Each field |
| Passage beats and alternatives | Each beat, assignment or alternative |
| Anything else | The whole record |

Two kinds of entry are not edits. A **start** holds a version's whole state, as it was when the log first met it: a new or imported world, an upgrade, or a switch to a version it hadn't recorded. It notes the Git checkpoint and the newest snapshot of that moment. A **checkout** records what the writer did in Versions, and its label says which: `switchVersion`, `restoreVersion`, `adoptVersion`, or `restoreActivity` for an Activity entry.

Stored requests and agent sessions are linked and never copied. A link must lead to a record the world stores, since entries are permanent; `brokenLinks` in `app/src/test/change-log.ts` checks it in tests. Document snapshots are not recorded, and neither is a write that changes nothing.

### Reading it

`storage.history` answers from indexes, without loading the whole log. It lists what this device wrote. What sync brought from others is read with `storage.sync` until `worldcrafter-m2op`.

- `changes({ document, block, before, limit })` lists changes, newest first, a page at a time.
- `entries(change)` gives one change's entries.
- `worldAt({ version, seq })` rebuilds a version as it was after an entry.
- `recordAt(entry, collection, key)` rebuilds one record as it was, reading only the entries that touched it.

### Undoing a change

`undoChange` in `app/src/undo/undo.ts` takes back any one change and keeps everything written since. It goes part by part, with the parts of the table above. A part goes back only if it still says what the change left. Otherwise the newer version stays, and the result lists the part with its older text and why it stayed:

| Reason | What it means |
|---|---|
| `changed` | It was changed again since |
| `removed` | It is gone, so there is nothing to put the older text in |
| `needed` | The change made it, and something written since uses it |
| `missing` | It would point at something that is gone |
| `trashed` | Its writing is in Trash |
| `unreadable` | Without it the app couldn't read the result |

- **Where blocks go.** A paragraph that comes back goes beside a neighbour it had. Blocks the change moved go back unless someone has moved them since.
- **Orders.** The order of paragraphs, scenes, beats or alternatives is a part of its own. One that was changed again stays and is listed like a text.
- **What later work names.** `RULES` in `references.ts` says what every field of a story record that could hold an ID is. It is checked against the record types, so adding such a field without classifying it fails the type check.
- **What the story needs.** The story that would result is checked by the rules every story edit passes. Whatever would break it stays.
- **One write.** The decision and the write are one step, in the queues every other command waits in, and everything goes in one storage transaction. A failure changes nothing.
- **Passages keep their text.** When the writer has made versions of a paragraph since, undoing the change that wrote it leaves that paragraph, as "something written since uses it". A passage that undo would bring back without its text stays closed. What was so before the change is left so, as when the writer had deleted the paragraph.
- **What undo leaves alone.** Requests, agent sessions and conversations stay as they were said.

An undo is a change of its own, `undo/<n>/<change>`, whose `why.undoes` names the change it took back. So the log alone says whether a change is undone, undoing an undo is a redo, and undoing the same change twice writes nothing the second time. What stayed is saved with the undo, in an agent record under `undo-reports/`: which parts and why, but never what they said. An entry can be rewritten until a server has it, so nothing here keeps a copy of one. Everything finds a change by its ID and reads the log when it needs the text.

`putBack` puts one of those older texts back over the newer one, as another change:

- An order goes back for the items still there. Whatever was added since stays, in its place.
- A paragraph that is gone goes back into its AI text, or where that stood if it is gone too.

`app/src/undo/describe.ts` puts a change into words, and `app/src/app/undo.ts` with `run-change.tsx` shows them under the agent's turn ("Topic sheet" in `DESIGN.md`).

### The agent's mark

A paragraph an agent last wrote has a mark beside it (decision 11 of mission `worldcrafter-cele`; "The Agent's Mark" in `DESIGN.md`). Nothing in the document says so. `app/src/undo/agent-marks.ts` works it out from the log: for each block, every change an agent's run made and what the block said after it. The mark shows while the block says what one of them left, and leads to the newest that did. So it goes when the writer edits the paragraph or the change is undone, and comes back with a redo.

Dismissing one is a decision of the writer's, so it is stored: an agent record under `agent-marks/<document>/`, naming the document, the block and the change ID. It holds no text, no entry ID and no `seq`, so it still fits if the entry is rewritten or arrives from another device. A later change by an agent to the same block has another change ID, and its mark shows.

### A document's history

`app/src/app/document-history.ts` turns the log into the History page. It keeps nothing: each page of the list, each text and each wording is read when it is shown, and changes are found by their ID.

- **A row is a change.** Typing that generated text ran through is several changes in the log, and one row where they are next to each other. A change is named by its `label` when `COMMANDS` words it, and otherwise only by who made it. That matters for a command that undoes another by hand, as the story tree page does: the log can't tell, so the list mustn't claim to. A generation that takes away another AI segment is "Regenerated AI text".
- **A scene or an article goes by its record's name.** The document's own title is left over from when it was made, so neither the text of a moment nor a row's detail mentions it. Only a loose document has its title in its history. `linkedName` finds the record, also in Trash, and for a document that is gone the deletion itself says whether its scene or article went with it.
- **Marks are the change's own.** The text is `recordAt` of the change's last entry. What it is compared with is each part's `before`, not the text one entry earlier, so what someone else wrote in the middle of an agent's run isn't shown as the run's.
- **A paragraph is its block ID.** Its wordings are the entries that wrote `block:<id>`, so they go on through a split, a join, a move and out of an AI segment. A paragraph that got a new ID starts a new history.
- **The request behind a wording** is the change's `why`, or for an agent's run its turn. A version of a passage the writer switched to names its own request; one from before versions did leads to the change that made it. A wording that comes back is still the one the request wrote.
- **Deleted documents** are found by reading the changes that aren't typing. Trash does it after showing its rows.

`restoreMoment` in `undo.ts` takes a document or one paragraph back to a moment, through the same queues, checks and single write as undo and `putBack`:

- The whole text goes back. A title goes back only with a loose document, since a scene's or article's name belongs to its story record.
- A paragraph that comes back gets its beat back, if that beat still exists. AI text that comes back is waiting to be accepted again, with the record of its request.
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

### What it costs

`bun run measure:history` measures this in headless Chrome, over the real storage, checkpoints and snapshot rule. It writes three whole days from a year of heavy writing and multiplies their average by 300. Each day has 2,000 new words, 40 paragraphs gone back over and 10 edits to story records, in about 290 saves and 100 checkpoints. By the end the world holds 290 scenes and 100 story records.

| Kept for a year of writing | Size |
|---|---|
| Change log | 118 MB |
| Document snapshots | 69 MB |
| Git objects and the operation journal | 245 MB |

So the log takes 37% of the 314 MB that snapshots and Git keep. These are the bytes the app stores, before any compression by the browser. A start adds one copy of the version's records on top, about 4 MB at the end of that year for each version the log meets.

| Saving a scene, median | Before the log (`2d6935f1`) | With it |
|---|---|---|
| 2,000 words | 0.5 ms | 1.4 ms |
| 10,000 words | 0.7 ms | 2.1 ms |

Figures from 2026-12-22, on a 12-core Linux desktop.
