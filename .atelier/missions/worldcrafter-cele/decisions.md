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
- **Each save is its own entry.** An agent run commits after every step, and typing saves many times. Each of those writes adds one permanent entry, in order, in the same transaction. Entries carry the ID of the change they belong to, and the writer sees and undoes the change as a whole. So the writer and the agent can take turns without confusing the record, a run that stops halfway is still one change, and a resumed run continues the same one.
- **Inside a change, each part is kept separately.** Undo compares part by part:

| Kind of record | Part |
|---|---|
| Document | Each top-level block and each block inside an AI segment, by its ID. Title, block order, and which blocks a segment holds are separate parts |
| Story record, tree record | Each field |
| Passage beats and alternatives | Each beat or alternative, by its ID |
| Anything else | The whole record |

- **A paragraph keeps its history when AI text is accepted,** because accepting moves its block out of the segment and keeps its ID.
- **Keystrokes stay with the editor.** Ctrl+Z works as it does now. The log starts from what is saved.

## 4. What does undo do when something changed since?

**Planner's decision:** each part goes back only if it still says what the change left there. Otherwise the newer version stays, and the writer is shown the older text and can take it by hand. If later work depends on something the change created, such as a scene that mentions a new character, that record stays too. Undo never leaves a world the app can't read.

Undo is a new change, so it can be undone, and nothing is ever removed from the log.

An undo covers everything the change touched in one write, or does nothing. Open editors save first, so unsaved typing becomes its own entry. The undo is then written, and open editors take the result in place. If a document it touches can't be saved, or text is still being generated there, Undo says so and waits for the writer.

**Requests and agent sessions belong to the whole world.** They explain where text came from, so every version shares them, and no undo, restore or switch removes them. The log links to them and never copies them, which also keeps it small. This holds from the day recording starts, so the old Versions screen stops removing them when it switches (lead, 2026-12-22: today's switch replaces them with the checkpoint's, which would leave the log's links pointing at nothing).

**Conversations belong to a version, as today.** They are recorded in the log. Undoing a change or returning to an earlier moment leaves them alone. A version started from an earlier moment gets the conversations as they were then.

## 5. DeltaDB's approach, or something smaller?

**Decision:** take its idea and leave its merging. [DeltaDB](https://zed.dev/blog/introducing-deltadb) records every operation, gives each a permanent identity and links it to the conversation behind it. It also merges simultaneous edits by many people and agents, using CRDTs.

Demiurge has one writer, one tab that saves, and permanent block IDs. Paragraph-level parts give undo and paragraph history without replacing the editor's data model. The cost is that two changes inside one paragraph can't be untangled automatically.

## 6. What happens to versions of the world?

**Decision:** naming a moment, starting another version from it, switching, comparing, archiving and restoring all stay, built on the log. The writer no longer makes checkpoints, because every moment is already recorded.

**Decision:** "Propose to Main" goes. It is an approval step between a writer and themselves. **Use this version as Main** replaces it: one undoable change to Main, which says first how much Main has changed since the version began, and works even if it has. Main keeps its own conversations and gains the version's, and undoing it removes neither. Existing proposals keep their note as text on the version.

Switching versions swaps the whole world, conversations included, as it does today. Requests and agent sessions stay (decision 4).

## 7. When is the old data deleted?

**Decision:** Git goes, and nobody needs bundles, on export or import.

**Planner's safeguard:** each world is converted when its writer tab first opens it, behind a progress screen with **Later**. The result is built apart from the live log and joined to it in one step, after it has been checked. Old data is deleted from that world only once everything matches and the world has since opened again normally.

Matching means:

- **Each checkpoint of each version** gives the same documents, story, trees, conversations and other records. That includes checkpoints only the Recovery list can still reach.
- **Each document snapshot,** from the live store or from inside any checkpoint, is in that document's history with the same text, time and reason. The log has no snapshot collection, so snapshots are compared this way and not as part of a checkpoint.
- **Each request and agent session** in any checkpoint is in the world. If two checkpoints hold different states of one session, both can be read.
- **Each entry in the Recovery list** becomes a line in the world's history with its text and time. Restoring a whole version list goes away. Undoing the change that switched, archived or replaced a version takes its place.
- **Each archived regeneration** is in its document's history with its text and request, for closed and removed documents too.
- **Each version** keeps its identity, name, the moment it started from, its archive state, its proposal note and whether it was adopted, and the world opens on the version that was active. (Lead, 2026-12-22: the checkpoints alone don't say where a version began, and **Use this version as Main** needs that to say how much Main has changed since.)

**Lead's addition, 2026-12-22:** the check records how far the old data went when it passed: the newest Recovery entry and the newest snapshot. Snapshots are still written after that, until worldcrafter-mnhn. Deletion goes ahead only if the old stores hold nothing newer than what was checked. If they do, the newer part is converted and checked first.

If anything differs, or the writer chooses Later, the old data stays, the app says so, and writing carries on with the log recording as before.

A world that isn't opened for months still has to convert, so a small reader for old Git objects stays. It needs no Git library.

## 8. Does anything get thinned out?

**Planner's decision:** no. Storing only the parts that changed should make the log small enough to keep whole, and criterion 7 checks that. That would leave nothing for worldcrafter-ey04 to thin. It belongs to worldcrafter-3z9j, whose lead settles it. If the measurement fails, bring the figures to Sumeet instead of deleting history.

## 9. What is in a backup?

**Planner's decision:** **Export as JSON** includes the history of every version by default, with a choice to leave it out. History can hold text the writer has since deleted, and the export page says so. A file with history needs a new format version, which older builds refuse. A file without it keeps today's version numbers.

This closes a gap: today the JSON backup leaves out every version of the world.

## 10. Is history shared between devices?

**Planner's decision:** not in this mission. A change that arrives by sync is recorded as coming from another device, so a document it replaces can be brought back. That takes over from `sync_conflict` snapshots. Ones already saved become history like any other snapshot. Changes carry permanent IDs that are unique across devices, so sharing them later stays possible.

## 11. How is text the agent edited marked?

**Planner's decision:** by its history, not by wrapping it. The log knows which paragraphs an agent last wrote, and the page shows a quiet mark that leads to the request. The writer can dismiss the mark, or it goes when they edit the paragraph.

AI segments stay for generated text the writer hasn't accepted. Wrapping an agent's edit in one would add an accept step (decision 2) and detach the paragraph's beats and alternatives.
