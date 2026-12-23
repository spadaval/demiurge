---
schema: atelier.item
schema_version: 3
id: worldcrafter-0e3x
title: Run Versions on the new history, and put that history in backups
status: in_review
mission: worldcrafter-cele
labels: []
priority: high
blocked_by:
- worldcrafter-m1ro
- worldcrafter-2zwj
implementers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3A99772b13-f399-492d-a584-164044d58668
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:50.959Z
---

## Goal

Versions stops depending on Git. The writer can go back to any moment instead of the last checkpoint, and a backup finally carries every version.

## Done when

- [x] Versions shows the versions the log has recorded, and no others, as decision 7 says. A world made by the live build with several versions opens on the version it was on, with that version and any switched to since worldcrafter-psh6. Their names, archive state and proposal notes are carried out of `revisions["refs"]` into the log's own records, as `architecture.md` says, and the active version becomes Main if Main isn't among them. The screen says once, plainly, that other versions and checkpoints from before recording began are no longer kept. For a kept version from before this item, **Use this version as Main** says it can't count Main's changes since.
- [x] From one place the writer can browse the world's changes, name a moment, see the world as it was, and restore it. Restoring is one undoable change.
- [x] They can start another version from any moment, switch, rename, archive and compare, as now. **Use this version as Main** replaces proposals, as decision 6 says, and undoing it gives back the earlier Main with later work kept. Requests behind AI text can still be reached after switching, restoring, starting a version from an earlier moment and using one as Main.
- [x] The history is readable at the scale of a real world: work is grouped by day and by who did it, and can be narrowed to the agent's changes.
- [x] Making checkpoints, on a timer or by hand, is gone. Git stops being written, and bundle export and import leave the interface.
- [x] **Export as JSON** carries the history of every version unless the writer leaves it out, and says it may hold deleted text. It restores into a fresh browser with everything. Export still never holds keys or provider settings.
- [x] World files of versions 1 to 7 still open. A file without history keeps the version number it has today.
- [x] Switching versions under unsaved work, in a second tab or during a generation is as safe as it is now, with the same tests.
- [x] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md, DESIGN.md, README.md and `docs/rebuild/history.md` describe it.
- [x] `cd app && bun run check` passes.

## Scope

In: the Versions screen, switching and the world file. Out: deleting old data and code, which is worldcrafter-mnhn, and merging versions.

The lead may split the world file into its own item, as long as the bundle export isn't removed before a backup can carry versions.

## Report

Versions now runs on the change log. The writer can see the world as it was after any change, name that moment, restore it, or start a version from it, and a JSON backup carries all of it. **`DB_VERSION` is 13**; `master` was at 12 when this was submitted.

### Upgrading a real world

- Step 13 (`createVersions` in `app/src/storage/indexeddb-versions.ts`) reads Git's list of versions and writes only rows no other step has. It changes no record of the world and deletes nothing. If worldcrafter-tpzx takes 13 first, this step can become 14 unchanged.
- `versions-upgrade.test.ts` runs it on `world-v12.json`, made by `master`'s own build at `56d32263`: three recorded versions, one that only Git had, and an edit since the last checkpoint. It also runs on the v10 and v11 worlds, and checks that the old stores still hold what they did.
- **An upgrade can't be taken back by reverting this commit.** A build at 12 refuses a database at 13, as with every earlier step.

### Choices to judge

- **Restoring and Use this version as Main are ordinary changes**, so Undo on their row takes them back and keeps later work. Text in Trash goes back too, unlike with other undos, because these changes move whole documents in and out of Trash themselves.
- **What the version count means.** "Main has changed 3 times" counts changes by the writer, the agent and generation since the two last agreed. It leaves out the app's own changes and those that only touched a discussion. It says "more than 100" past that.
- **Conversations that went on in both** are added to Main as a second one, named after the version. A new question there starts a session of its own.
- **After Use as Main, Main has the version's passage alternatives**, not a mix of both. After a restore, the alternatives made since are kept.
- **If Main is one of the versions the log never met**, the version that was open becomes Main, as decision 7 says. It keeps its open tabs.
- **A file whose log doesn't lead to its records** is imported, and its history goes on from the records.

### Two faults found on the way, both fixed

The log lists a change only in the version it was made in. So text carried into another version lost what the log knew of it:

- **The agent's marks** disappeared after starting a version, or after using one as Main. `agent-marks.ts` now reads every version. Dismissals already belonged to the whole world, and hold across a switch, a restore and an import with history (`agent-marks.test.ts`).
- **The request behind accepted AI text** couldn't be reached from Paragraph history in those same cases. It can now (`requests-across-versions.test.ts`).

### The lead's notes

- **`passagesLost`** isn't called for these two. `readingsBack` in the same file applies the same rule to a whole text, closing any passage with no version in it, and also reopens the ones that had one then. The property test in `world.test.ts` checks with `missingBlocks` that no passage names missing text.
- **What sync asks of the log:** nothing copies an entry. Named moments hold a change ID and a `seq`, and everything goes through `lineSpans`. Version IDs never change, and `storage.versions` can be read outside the screen.

### Left for worldcrafter-mnhn

- No app code opens Git's history any more. `app/src/history/` stays for its tests and for `measure:history`.
- Each save still changes one small token in the `revisions` store, which Git's code used to notice edits. Document snapshots are still written.

### How it was checked

- `bun run check` passes as one command: 5,116 pass, 0 fail.
- `bun run check:versions` is new. In headless Chrome at 320, 860 and 1,400px, with touch at the first two and the keyboard at all three, it types in a scene, restores a moment under it, undoes that, starts and switches to a version, uses it as Main and undoes that. I also looked at screenshots at 320 and 1,400px.
- With 5,000 changes over a year, Versions opens in about 0.1 s, an old moment shows in under 0.1 s, and a backup of 6.7 MB takes 0.15 s.
- The six older browser trials pass too.
- The tests that a switch is refused before and during a save, for ten kinds of work, were moved over as they were. Restoring a moment has the same ones. The tests of the checkpoint timer went with it.

### Not checked

- **Sumeet's own world.** The fixtures are synthetic, so export a backup before the first run on a real one.
- **Real models, and real phones.** Touch was simulated.
- **Import with history through the browser.** Tests cover it over a simulated IndexedDB, not in Chrome.
