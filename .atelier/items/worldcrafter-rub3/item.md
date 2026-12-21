---
schema: atelier.item
schema_version: 3
id: worldcrafter-rub3
title: Show the current manuscript total on World home as writing changes
status: building
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-skjo
- worldcrafter-pdd6
implementers:
- thread:delegated-task:command%3Amcp%3Aa931aa2b-644c-4b5a-93ef-5b2525ac36c9%3Adelegate-task%3A32bc448f-c15a-4d16-80d3-834a64c2b25c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:34.814Z
---

## Goal

Show the current world manuscript total on World home, using both the shared selection and the written-word rules. A reader can inspect or refresh a saved view. A writer can edit in another pane without seeing duplicated or obsolete totals.

## Ready for review

- [ ] Show a current manuscript total on World home for a writer and a labelled saved total with Refresh for a reader. Cover zero words, loading, approximate totals, incomplete reading, retry and failed saves. Name affected active pages without revealing hidden titles or bodies. A failed whole read leaves no apparent current total.
- [ ] Use `readSavedWriting` and `projectManuscript` in one service scoped to the current world and version. Check active scene order, distinct membership for repeated titles, direct and unassigned work and planned scenes. Retain the classified pages, permitted metadata, aliases and visible plain bodies for Find. A missing article affects search completeness alone. A disputed scene makes both views incomplete.
- [ ] Exercise the writer's live text in two panes and through tab close and reopen. Check one contribution per visible scene during unsaved typing, failed save, retry, undo, an alternative switch and creation with a pending link. Follow edits in loose drafts and articles, including first prose through pending adoption, failure and retry. Never count them in the manuscript or show article prose as a loose draft.
- [ ] Withhold unfinished generated text. A saved interrupted segment stays incomplete through reader refresh, writer reopen and failed recovery save. Require a successful save and a fresh read of ready text before counting the recovered words. Test a new live generation and Stop. Reading the total must never open a document, repair a record or call a model.
- [ ] Exercise delayed and failed reads, reconnect, moves, committed removal even when refresh fails, restoration, version change and another world with matching IDs. Prove stale reads and cached bodies cannot replace newer edits or restore hidden material. Reader refresh picks up another writer's saved changes without writing.
- [ ] Measure a larger fixture. Show that rapid edits to one scene do not reread storage or reprocess unchanged bodies on each key. Keep text and selections out of durable workspace preferences. Include focused service and app tests, check narrow and wide layout and update PRODUCT.md and DESIGN.md. Run `bun run check` in `app`.

## Scope

Connect the two enablers through one workspace service. Preserve the classified pages and legacy aliases for Find. Overlay scene, article and loose draft sessions and the first unsaved article editor through adoption. Withhold stored generating segments until writer recovery saves and a fresh read confirms ready. Test a reader refresh and failed recovery save. Cover unsaved edits and failed saves, pending scene and article links, split and closed tabs, undo and alternative changes, delayed or failed reads, reconnect, moves, removal, restore, version and world changes. Reject stale completions. Make incomplete and approximate totals clear and recoverable. Avoid rereading the library per keystroke. Include app tests, a scale measurement and the product and design notes. Keep selection data out of persistent UI state.
