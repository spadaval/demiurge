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

**Decision, Sumeet, 2026-12-23:** old Git history and document snapshots are deleted without being converted. Asked "Can the old Git history and snapshots be deleted? Your current worlds would stay, but their old versions, checkpoints and snapshots would be gone for good", Sumeet answered "Yes, deleting the old git stuff is fine", having said earlier that day "There's nothing in the app yet that matters." This replaces the planner's safeguard of converting and checking each world first, and worldcrafter-x81a is dropped.

What goes, when the writer's tab first opens a world on worldcrafter-mnhn's build: its Git objects, the Recovery list, Git's list of versions once the kept versions' details have been carried over, and its document snapshots. `architecture.md` names the stores.

What must survive: every current record of the world, and everything the log has recorded since worldcrafter-psh6.

**Lead's rules for what the answer left open, 2026-12-23:**

- **Versions.** A world keeps the versions the log has recorded: the one that was active when recording began, and any the writer has switched to since. Every other version exists only in Git, because only the active version's records are in the world's stores. The kept versions' names, archive state and proposal notes are carried out of Git's list into the log's own records before that list is deleted. A kept version from before worldcrafter-0e3x has no recorded moment where it left Main, so **Use this version as Main** says that plainly instead of counting Main's changes since. A version the log never met exists only in Git and goes with it. If Main is one of those, the version the world is on becomes Main.
- **Archived regenerations.** Sumeet, 2026-12-23, asked "when you regenerate AI text, the app keeps the text it replaced. Can those old copies be deleted along with the old Git history?": "yes, delete the old regenerated copies too". So the replaced text the old system stored goes with the old data, unconverted, and **Earlier regenerations** in the writing tools goes with it. This covers only those stored copies. It doesn't cover passage alternatives, or the alternatives worldcrafter-2zwj keeps from now on. The same records also say which request wrote text that was accepted, so only the replaced text is deleted, unless nothing else reads the record.
- **World files.** Files from earlier formats still open. Snapshots inside one are not brought in.
- **Removal can't hurt.** It happens apart from any change to the world's records, and a removal that fails or stops halfway leaves a world that opens and saves.

## 8. Does anything get thinned out?

**Planner's decision:** no. Storing only the parts that changed should make the log small enough to keep whole, and criterion 7 checks that. That would leave nothing for worldcrafter-ey04 to thin. It belongs to worldcrafter-3z9j, whose lead settles it. If the measurement fails, bring the figures to Sumeet instead of deleting history.

## 9. What is in a backup?

**Planner's decision:** **Export as JSON** includes the history of every version by default, with a choice to leave it out. History can hold text the writer has since deleted, and the export page says so. A file with history needs a new format version, which older builds refuse. A file without it keeps today's version numbers.

This closes a gap: today the JSON backup leaves out every version of the world.

## 10. Is history shared between devices?

**Planner's decision:** not in this mission. A change that arrives by sync is recorded as coming from another device, so a document it replaces can be brought back. That takes over from `sync_conflict` snapshots. Sync was never switched on, so none exist to keep. Changes carry permanent IDs that are unique across devices, so sharing them later stays possible.

## 11. How is text the agent edited marked?

**Planner's decision:** by its history, not by wrapping it. The log knows which paragraphs an agent last wrote, and the page shows a quiet mark that leads to the request. The writer can dismiss the mark, or it goes when they edit the paragraph.

AI segments stay for generated text the writer hasn't accepted. Wrapping an agent's edit in one would add an accept step (decision 2) and detach the paragraph's beats and alternatives.
