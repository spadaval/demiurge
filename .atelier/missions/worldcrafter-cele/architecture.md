# What the code allows

Checked against master at `4b30e238` on 2026-12-22. The lead keeps this current.

## Where recording goes

In `app/src/storage/indexeddb.ts` every write to a synced collection goes through `putLive` or `putTombstone`, inside one transaction. Recording there makes the write and its log entry succeed or fail together, and no caller can forget it. `memory.ts` needs the same behaviour, and the shared contract tests in `contract.ts` cover both.

Three paths replace many records at once and need a decision of their own: `restore` (a new world from a file), `publish` with a checkout (switching or restoring a version today), and `clear` inside that checkout, which doesn't pass through `putTombstone`.

Storage doesn't know who is writing. Callers have to pass that in: the story store, agent runner, proposals, bookkeeping, generation, document sessions, trees and sync. A write that names nobody is still recorded, as made by the app.

## Seams to agree early

- **What a change is:** its ID, time, version of the world, who, why (request, session or topic), a label, and its parts before and after. worldcrafter-psh6 owns this. Every other item reads it.
- **Undo through an open editor.** A `DocumentSession` is the only writer of its document and would save over a change made underneath it. Undo and agent prose edits must go through the live session when there is one. worldcrafter-cphx builds that path and worldcrafter-yx9v uses it.
- **Versions during the changeover.** Until worldcrafter-0e3x lands, the old Versions screen still switches versions by replacing the whole world. Record each change against the version that was active (`catalog.active`), and record a switch as a switch, not as thousands of edits.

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

Checkpoints contain document snapshots too, so the same snapshot can appear in many of them.

## Hot files

`app/src/storage/indexeddb.ts`, `memory.ts`, `types.ts` and `contract.ts`, and `app/src/workspace/document-session.ts`. Don't run two items that edit these at once, including story tree items.
