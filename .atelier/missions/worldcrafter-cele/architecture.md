# What the code allows

Checked against master at `4b30e238` on 2026-12-22 by the planner, and again at `2d6935f1` on 2026-12-22 by the lead, who added the undo contract, the rule for requests during a switch and the section on going live. The lead keeps this current.

## Where recording goes

In `app/src/storage/indexeddb.ts` every write to a synced collection goes through `putLive` or `putTombstone`, inside one transaction. Recording there makes the write and its log entry succeed or fail together, and no caller can forget it. `memory.ts` needs the same behaviour, and the shared contract tests in `contract.ts` cover both.

Three paths replace many records at once and need a decision of their own: `restore` (a new world from a file), `publish` with a checkout (switching or restoring a version today), and `clear` inside that checkout, which doesn't pass through `putTombstone`.

Storage doesn't know who is writing. Callers have to pass that in: the story store, agent runner, proposals, bookkeeping, generation, document sessions, trees and sync. A write that names nobody is still recorded, as made by the app.

## Seams to agree early

- **Entries and changes.** An entry is one storage transaction: permanent, ordered, with its parts before and after. A change is every entry that shares a change ID, with who, why (request, session or topic), a label and the version of the world. The agent runner commits each tool call separately and recovers by that (`docs/rebuild/story-agent.md`), so a run is many entries and one change. worldcrafter-psh6 owns both formats. Every other item reads it.
- **Undo through an open editor.** A `DocumentSession` is the only writer of its document and would save over a change made underneath it. Undo and agent prose edits must go through the live session when there is one. worldcrafter-cphx builds that path: save open sessions, write one batch across every record the undo touches, then patch the open editors without another save. `BatchWrite` lacks several kinds this needs, such as deleting a document or annotation. worldcrafter-2zwj and worldcrafter-yx9v use the path, one after the other. The contract is below.
- **Requests and agent sessions outlive a switch.** Today's checkout (`publish` with a checkout, `indexeddb.ts`) clears every collection, `requests` and `agentRecords` included, and writes the checkpoint's. Log entries link to those records and never copy them, so from worldcrafter-psh6 on a switch, restore or adoption in the old Versions screen keeps the ones the world holds and adds the checkpoint's where the key is new. Where both hold the same key the world's copy stays.
- **Versions during the changeover.** Until worldcrafter-0e3x lands, the old Versions screen still switches versions by replacing the whole world. Record each change against the version that was active (`catalog.active`), and record a switch as a switch, not as thousands of edits. The first time the log meets a version, it records that version's whole state as a starting point, or replay has nothing to stand on.
- **Where old and new history meet.** They don't: old history is deleted, not converted (decision 7). Git and snapshots keep running until worldcrafter-0e3x and worldcrafter-mnhn, and the log is the only record that outlives them.
- **What sync asks of the log.** Mission worldcrafter-ezlm (sync through one shared database) replaced worldcrafter-zvj0 on 2026-12-23 and sends the log itself between devices. Three things follow for this mission's items.
  - **An entry is permanent only once the server has it.** Entries not yet sent can be rewritten when another device's changes arrive. They keep their name, time, who, why and change ID. So nothing in this mission keeps a copy of an entry's contents: undo, Show, history screens and the AI mark read the log when they need it, and find a change by its change ID.
  - **Entries from several devices will sit in one store.** worldcrafter-m1ro and worldcrafter-0e3x build on readers that see this device's entries. worldcrafter-m2op widens them later, so neither item assumes an entry's device is this one where it doesn't have to.
  - **`who: "device"` goes,** because entries received from another device keep their own `who`.
- **Version identity outside Versions.** When worldcrafter-0e3x rebuilds switching, a version's identity stays stable and can be read by code outside the Versions screen. worldcrafter-ezlm syncs versions by it.
- **Shared files with worldcrafter-ezlm.** Its items edit the storage files and later `workspace.ts` and `document-session.ts`. The two leads agree who edits them when, and who raises `DB_VERSION`.

## Writing under an open editor

worldcrafter-cphx builds one path for a write that comes from outside a document's editor, and worldcrafter-2zwj and worldcrafter-yx9v reuse it. Checked in `document-session.ts`, `workspace.ts`, `story/store.ts` and `app/passages-controller.ts`:

- **One decision, one write.** Whether each part still says what the change left is decided against what storage holds in the same step that writes the result. Document saves, story saves and agent tool calls all pass through the story writer queue (`serialised` in `story/store.ts`), so the undo runs as one command in that queue. A session's `flush` enters the same queue, so sessions are flushed before the undo enters it, never from inside.
- **Nothing is typed in between.** Between the flush and the patch, the documents the undo touches take no input. Otherwise typing that lands after the flush is either lost to the patch or, saved a moment later, quietly puts back a part the undo recorded as taken back.
- **Sessions still loading count as open.** `workspace.ts` keeps sessions that are loading apart from loaded ones. One that read its document before the undo would later save that older copy over it.
- **The session's own state moves too.** A session saves its whole document from the editor, with the title from its own store. After the patch the editor, the title and the saved marker all agree with storage, so the next save writes nothing new and records no entry.
- **So do the sidecars.** The passages controller keeps a document's beats and alternatives in memory (`beatsData` and `branchesData`) and writes them with every save through `onSaving`. Generation keeps provenance the same way. An undo that changes those annotations must update that state, or the next save puts the old ones back.
- **Documents that appear or go.** Undoing a change that created an open document closes its session. Undoing a deletion brings the document back with its story link, under the same rules as `assertActiveDocument`.
- **The editor's undo stack.** Steps recorded before the patch refer to blocks that may have moved or gone. Clear the stack, or prove that replaying it is safe.

## Known traps

- `passage-branches:<document>` and `passage-beats:<document>` each hold everything for a document in one record. Compared whole, any later alternative would block undo.
- Undoing a story change must leave a story `src/story/store.ts` accepts. Records refer to each other.
- Undoing a deleted block has to put it back in a sensible place when its neighbours have moved or gone.
- The editor's own undo stack must not replay over an undone change (`app/src/editor/ai-segment.ts` and `passage-plugin.ts` both attach to it).
- The `revisions` store also holds `creationToken`, which guards against opening another world's storage. It isn't Git and can't go with it. (`working` is Git's and goes; see "Old Git data".)
- Raising `DB_VERSION` makes older open tabs step aside, so they can't write without recording.
- About a dozen test files outside `src/history/` use `Repository` or bundles to check that their own records survive. Their coverage has to move, not disappear.

## Old Git data

Nothing converts it (decision 7). What is deleted: the `gitObjects` store, `snapshots` and `snapshotContent`, and from `revisions` the `op:<id>` records, `refs` and `working`. `working` is Git's own token for unsaved work, rewritten by every ordinary save. Only `creationToken` stays in `revisions`: it guards against opening another world's storage.

`refs` is the one thing in there the new history still needs. It is the only place that holds which version is active and each version's name, archive state and proposal note; worldcrafter-psh6's log keeps a version's ID and nothing else about it. So the step that carries those details into the log's own records runs before `refs` is deleted, on every path to it. That includes a world last opened on the live build, or on worldcrafter-psh6's, that first opens on worldcrafter-mnhn's. The step reads `refs`, which is plain JSON, and no Git object.

Only the writer's tab removes anything. A read-only tab holds a writable database once the version matches, and is kept from writing only by its storage adapter. The starting points worldcrafter-psh6 records still note the Git head and snapshot they matched; nothing uses the note now.

## Going live

Cloudflare deploys every push to master to the site that holds Sumeet's worlds, which the build at `2d6935f1` (`DB_VERSION` 10) made. An older build won't open a database a newer one upgraded, so a merge that raises `DB_VERSION` is fixed by going forward, not by reverting.

- Each item that raises `DB_VERSION` or converts stored data tests the upgrade on a world made by the build that is live when the item starts, kept as a fixture. A world made by the item's own build proves nothing about an upgrade.
- Sumeet waived the JSON backups before these pushes on 2026-12-23: "There's nothing in the app yet that matters. We'll skip the backups."

## Hot files

`app/src/storage/indexeddb.ts`, `memory.ts`, `types.ts` and `contract.ts`, and `app/src/workspace/document-session.ts`. Don't run two items that edit these at once, including story tree items.
