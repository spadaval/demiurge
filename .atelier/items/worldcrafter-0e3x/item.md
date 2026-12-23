---
schema: atelier.item
schema_version: 3
id: worldcrafter-0e3x
title: Run Versions on the new history, and put that history in backups
status: open
mission: worldcrafter-cele
labels: []
priority: high
blocked_by:
- worldcrafter-x81a
- worldcrafter-m1ro
- worldcrafter-2zwj
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:50.959Z
---

## Goal

Versions stops depending on Git. The writer can go back to any moment instead of the last checkpoint, and a backup finally carries every version.

## Done when

- [ ] Sumeet has settled the open question in decision 6, and it is written there.
- [ ] Opening a world as its writer converts its old history (worldcrafter-x81a) behind a progress screen with **Later**. After Later or a failure the world opens and saves normally, and Versions, document history and export each say that older history isn't included yet and offer to try again. Switching versions waits until it is done.
- [ ] From one place the writer can browse the world's changes, name a moment, see the world as it was, and restore it. Restoring is one undoable change.
- [ ] They can start another version from any moment, switch, rename, archive and compare, as now. Taking a version into Main works as decision 6 says. Requests behind AI text can still be reached after switching, restoring, starting a version from an earlier moment and taking one into Main.
- [ ] The history is readable at the scale of a real world: work is grouped by day and by who did it, and can be narrowed to the agent's changes.
- [ ] Making checkpoints, on a timer or by hand, is gone. Git stops being written, and bundle export and import leave the interface.
- [ ] **Export as JSON** carries the history of every version unless the writer leaves it out, and says it may hold deleted text. It restores into a fresh browser with everything. Export still never holds keys or provider settings.
- [ ] World files of versions 1 to 7 still open. A file without history keeps the version number it has today.
- [ ] Switching versions under unsaved work, in a second tab or during a generation is as safe as it is now, with the same tests.
- [ ] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md, DESIGN.md, README.md and `docs/rebuild/history.md` describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: the Versions screen, switching, the conversion run and the world file. Out: deleting old data and code, which is worldcrafter-mnhn, and merging versions.

The lead may split the world file into its own item, as long as the bundle export isn't removed before a backup can carry versions.
