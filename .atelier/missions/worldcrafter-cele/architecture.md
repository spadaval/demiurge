# What the code allows

Checked against master at `4b30e238` on 2026-12-22. The lead keeps this current.

## Where recording goes

In `app/src/storage/indexeddb.ts` every write to a synced collection goes through `putLive` or `putTombstone`, inside one transaction. Recording there makes the write and its log entry succeed or fail together, and no caller can forget it. `memory.ts` needs the same behaviour, and the shared contract tests in `contract.ts` cover both.

Three paths replace many records at once and need a decision of their own: `restore` (a new world from a file), `publish` with a checkout (switching or restoring a version today), and `clear` inside that checkout, which doesn't pass through `putTombstone`.

Storage doesn't know who is writing. Callers have to pass that in: the story store, agent runner, proposals, bookkeeping, generation, document sessions, trees and sync. A write that names nobody is still recorded, as made by the app.

## Seams to agree early

- **Entries and changes.** An entry is one storage transaction: permanent, ordered, with its parts before and after. A change is every entry that shares a change ID, with who, why (request, session or topic), a label and the version of the world. The agent runner commits each tool call separately and recovers by that (`docs/rebuild/story-agent.md`), so a run is many entries and one change. worldcrafter-psh6 owns both formats. Every other item reads it.
- **Undo through an open editor.** A `DocumentSession` is the only writer of its document and would save over a change made underneath it. Undo and agent prose edits must go through the live session when there is one. worldcrafter-cphx builds that path: save open sessions, write one batch across every record the undo touches, then patch the open editors without another save. `BatchWrite` lacks several kinds this needs, such as deleting a document or annotation. worldcrafter-2zwj and worldcrafter-yx9v use the path, one after the other.
- **Versions during the changeover.** Until worldcrafter-0e3x lands, the old Versions screen still switches versions by replacing the whole world. Record each change against the version that was active (`catalog.active`), and record a switch as a switch, not as thousands of edits. The first time the log meets a version, it records that version's whole state as a starting point, or replay has nothing to stand on.
- **Where old and new history meet.** At each starting point the log notes the Git head and newest snapshot it matches. Git and snapshots keep running until worldcrafter-0e3x, so the same edits exist twice from then on. worldcrafter-x81a uses the note to take from Git only what came before, plus named checkpoints and version actions made since.

## Known traps

- `passage-branches:<document>` and `passage-beats:<document>` each hold everything for a document in one record. Compared whole, any later alternative would block undo.
- Undoing a story change must leave a story `src/story/store.ts` accepts. Records refer to each other.
- Undoing a deleted block has to put it back in a sensible place when its neighbours have moved or gone.
- The editor's own undo stack must not replay over an undone change (`app/src/editor/ai-segment.ts` and `passage-plugin.ts` both attach to it).
- The `revisions` store also holds `creationToken`, which guards against opening another world's storage, and `working`. Neither is Git, so neither can go with it.
- Raising `DB_VERSION` makes older open tabs step aside, so they can't write without recording.
- About a dozen test files outside `src/history/` use `Repository` or bundles to check that their own records survive. Their coverage has to move, not disappear.

## Old Git data

Git objects are stored loose, one per key, in the `gitObjects` store. Bundle import rewrites packs into loose objects. So reading old history needs inflate and a parser for blobs, trees and commits, and no Git library. `Assumption: the browser's DecompressionStream can inflate them; verified by: worldcrafter-x81a on a fixture made by today's build.`

Checkpoints contain document snapshots too, so the same snapshot can appear in many of them. The `op:<id>` records in `revisions` are the Recovery list, and can point at commits no version reaches any more.

## Hot files

`app/src/storage/indexeddb.ts`, `memory.ts`, `types.ts` and `contract.ts`, and `app/src/workspace/document-session.ts`. Don't run two items that edit these at once, including story tree items.
