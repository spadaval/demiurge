---
schema: atelier.item
schema_version: 3
id: worldcrafter-0e3x
title: Run Versions on the new history, and put that history in backups
status: building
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

- [ ] Versions shows the versions the log has recorded, and no others, as decision 7 says. A world made by the live build with several versions opens on the version it was on, with that version and any switched to since worldcrafter-psh6. Their names, archive state and proposal notes are carried out of `revisions["refs"]` into the log's own records, as `architecture.md` says, and the active version becomes Main if Main isn't among them. The screen says once, plainly, that other versions and checkpoints from before recording began are no longer kept. For a kept version from before this item, **Use this version as Main** says it can't count Main's changes since.
- [ ] From one place the writer can browse the world's changes, name a moment, see the world as it was, and restore it. Restoring is one undoable change.
- [ ] They can start another version from any moment, switch, rename, archive and compare, as now. **Use this version as Main** replaces proposals, as decision 6 says, and undoing it gives back the earlier Main with later work kept. Requests behind AI text can still be reached after switching, restoring, starting a version from an earlier moment and using one as Main.
- [ ] The history is readable at the scale of a real world: work is grouped by day and by who did it, and can be narrowed to the agent's changes.
- [ ] Making checkpoints, on a timer or by hand, is gone. Git stops being written, and bundle export and import leave the interface.
- [ ] **Export as JSON** carries the history of every version unless the writer leaves it out, and says it may hold deleted text. It restores into a fresh browser with everything. Export still never holds keys or provider settings.
- [ ] World files of versions 1 to 7 still open. A file without history keeps the version number it has today.
- [ ] Switching versions under unsaved work, in a second tab or during a generation is as safe as it is now, with the same tests.
- [ ] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md, DESIGN.md, README.md and `docs/rebuild/history.md` describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: the Versions screen, switching and the world file. Out: deleting old data and code, which is worldcrafter-mnhn, and merging versions.

The lead may split the world file into its own item, as long as the bundle export isn't removed before a backup can carry versions.
