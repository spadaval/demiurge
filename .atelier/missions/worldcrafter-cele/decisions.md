# History decisions

Settled with Sumeet on 2026-12-22 unless marked as the planner's.

## 1. What is history, and what is an alternative?

**Decision:** history is what happened. An alternative is a choice the writer still has. Passage alternatives and story tree nodes stay as records in the world, and history records changes to them like any other change.

This settles where a generation lives. Its text is in the document or tree. The change that put it there is in the history, with a link to the request. If it replaced something the writer may want to choose again, the earlier text is an alternative.

## 2. Approve first, or undo afterwards?

**Decision:** undo afterwards. The agent acts, and the writer can see and reverse what it did. Nothing in this mission adds an accept step.

## 3. How fine is a change?

**Planner's decision, easy to adjust:**

- **One change is one thing somebody did:** an agent run, a generation, a command, an undo, or a burst of typing in one document. A burst ends after a minute without typing, after five minutes, when the document closes, or when anyone else changes that document.
- **Inside a change, each part is kept separately.** Undo compares part by part:

| Kind of record | Part |
|---|---|
| Document | Each top-level block, by its ID, plus the title and block order |
| Story record, tree record | Each field |
| Passage beats and alternatives | Each beat or alternative, by its ID |
| Anything else | The whole record |

- **Keystrokes stay with the editor.** Ctrl+Z works as it does now. The log starts from what is saved.

## 4. What does undo do when something changed since?

**Planner's decision:** each part goes back only if it still says what the change left there. Otherwise the newer version stays, and the writer is shown the older text and can take it by hand. If later work depends on something the change created, such as a scene that mentions a new character, that record stays too. Undo never leaves a world the app can't read.

Undo is a new change, so it can be undone, and nothing is ever removed from the log.

Conversations, agent sessions and stored requests are not undone. They record why a change was made. Returning the world to an earlier moment leaves them alone too.

## 5. DeltaDB's approach, or something smaller?

**Decision:** take its idea and leave its merging. [DeltaDB](https://zed.dev/blog/introducing-deltadb) records every operation, gives each a permanent identity and links it to the conversation behind it. It also merges simultaneous edits by many people and agents, using CRDTs.

Demiurge has one writer, one tab that saves, and permanent block IDs. Paragraph-level parts give undo and paragraph history without replacing the editor's data model. The cost is that two changes inside one paragraph can't be untangled automatically.

## 6. What happens to versions of the world?

**Decision:** naming a moment, starting another version from it, switching, comparing, archiving and restoring all stay, built on the log. The writer no longer makes checkpoints, because every moment is already recorded.

**Planner's proposal, for Sumeet to judge:** "Propose to Main" goes. It is an approval step between a writer and themselves. **Use this version as Main** replaces it: one undoable change to Main, which says first how much Main has changed since the version began, and works even if it has. Existing proposals keep their note as text on the version.

Switching versions swaps the whole world, conversations included, as it does today.

## 7. When is the old data deleted?

**Decision:** Git goes, and nobody needs bundles, on export or import.

**Planner's safeguard:** each world is converted when its writer tab first opens it, and every converted checkpoint and snapshot is compared with the original. Old data is deleted from that world only once all of them match and the world has since opened again normally. If anything differs, the old data stays, the app says so, and writing carries on.

A world that isn't opened for months still has to convert, so a small reader for old Git objects stays. It needs no Git library.

## 8. Does anything get thinned out?

**Planner's decision:** no. Storing only the parts that changed should make the log small enough to keep whole, and criterion 7 checks that. This removes the open question in worldcrafter-ey04 about how long to keep snapshots. If the measurement fails, bring the figures to Sumeet instead of deleting history.

## 9. What is in a backup?

**Planner's decision:** **Export as JSON** includes the history of every version by default, with a choice to leave it out. History can hold text the writer has since deleted, and the export page says so. A file with history needs a new format version, which older builds refuse. A file without it keeps today's version numbers.

This closes a gap: today the JSON backup leaves out every version of the world.

## 10. Is history shared between devices?

**Planner's decision:** not in this mission. A change that arrives by sync is recorded as coming from another device, so a document it replaces can be brought back. That takes over from `sync_conflict` snapshots. Changes carry permanent IDs that are unique across devices, so sharing them later stays possible.
