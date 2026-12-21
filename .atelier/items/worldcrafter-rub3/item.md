---
schema: atelier.item
schema_version: 3
id: worldcrafter-rub3
title: Show the current manuscript total on World home as writing changes
status: changes_requested
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-skjo
- worldcrafter-pdd6
implementers:
- thread:delegated-task:command%3Amcp%3Aa931aa2b-644c-4b5a-93ef-5b2525ac36c9%3Adelegate-task%3A32bc448f-c15a-4d16-80d3-834a64c2b25c
- thread:delegated-task:command%3Amcp%3A26acea0c-d4cf-409c-8588-46110ee911cf%3Adelegate-task%3A57fdcafa-ef48-4efd-a8a0-44420e081e22
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:34.814Z
---

## Goal

Show the current world manuscript total on World home, using both the shared selection and the written-word rules. A reader can inspect or refresh a saved view. A writer can edit in another pane without seeing duplicated or obsolete totals.

## Ready for review

- [x] Show a current manuscript total on World home for a writer and a labelled saved total with Refresh for a reader. Cover zero words, loading, approximate totals, incomplete reading, retry and failed saves. Name affected active pages without revealing hidden titles or bodies. A failed whole read leaves no apparent current total.
- [x] Use `readSavedWriting` and `projectManuscript` in one service scoped to the current world and version. Check active scene order, distinct membership for repeated titles, direct and unassigned work and planned scenes. Retain the classified pages, permitted metadata, aliases and visible plain bodies for Find. A missing article affects search completeness alone. A disputed scene makes both views incomplete.
- [x] Exercise the writer's live text in two panes and through tab close and reopen. Check one contribution per visible scene during unsaved typing, failed save, retry, undo, an alternative switch and creation with a pending link. Follow edits in loose drafts and articles, including first prose through pending adoption, failure and retry. Never count them in the manuscript or show article prose as a loose draft.
- [x] Withhold unfinished generated text. A saved interrupted segment stays incomplete through reader refresh, writer reopen and failed recovery save. Require a successful save and a fresh read of ready text before counting the recovered words. Test a new live generation and Stop. Reading the total must never open a document, repair a record or call a model.
- [x] Exercise delayed and failed reads, reconnect, moves, committed removal even when refresh fails, restoration, version change and another world with matching IDs. Prove stale reads and cached bodies cannot replace newer edits or restore hidden material. Reader refresh picks up another writer's saved changes without writing.
- [x] Measure a larger fixture. Show that rapid edits to one scene do not reread storage or reprocess unchanged bodies on each key. Keep text and selections out of durable workspace preferences. Include focused service and app tests, check narrow and wide layout and update PRODUCT.md and DESIGN.md. Run `bun run check` in `app`.

## Scope

Connect the two enablers through one workspace service. Preserve the classified pages and legacy aliases for Find. Overlay scene, article and loose draft sessions and the first unsaved article editor through adoption. Withhold stored generating segments until writer recovery saves and a fresh read confirms ready. Test a reader refresh and failed recovery save. Cover unsaved edits and failed saves, pending scene and article links, split and closed tabs, undo and alternative changes, delayed or failed reads, reconnect, moves, removal, restore, version and world changes. Reject stale completions. Make incomplete and approximate totals clear and recoverable. Avoid rereading the library per keystroke. Include app tests, a scale measurement and the product and design notes. Keep selection data out of persistent UI state.

## Report

World home now shows one current manuscript total for a writer and a labelled saved total with Refresh for a reader. Unsaved writing and failed saves remain visible, with an explicit Retry saves action. Incomplete scene reading replaces the number with affected active scene names and telling-order positions. A failed whole read shows no total. Approximate counting is labelled.

The [shared workspace writing service](../../../app/src/workspace/writing.ts) combines `readSavedWriting` and `projectManuscript`. It retains ordered scene membership and classified pages, permitted metadata, aliases and visible plain/source-map/Markdown projections for later consumers. Only scenes contribute words. First article prose stays with its article before and during adoption. The service opens no editor, repairs no record and calls no model. It keeps all writing and selections out of preferences.

Saved interrupted segments remain withheld when a writer editor normalizes them to ready. Memory and fake IndexedDB tests confirm that reader refresh and flush do not recover them; failed writer recovery remains incomplete; and a successful save must be followed by a fresh ready read before words become eligible. A failed confirmation read leaves no total. New live generation and Stop are covered separately.

App service startup awaits the initial writing read, so its version checks settle before consumers start checkpoint guards. Story commit notifications invalidate immediately, independently of the bible's refresh result. Superseded reads cannot reintroduce removed material. Read delivery overlays the newest editor trees. Connection retries, version checks and page-cache suspension prevent an old selection from crossing its lifetime. Projection caches use immutable tree identity and coalesce editor notifications; typing neither reads storage nor reprojects unchanged bodies.

Evidence is in the permanent [service tests](../../../app/src/workspace/writing.test.ts), [World home tests](../../../app/src/app/world-home.app.test.tsx) and [workspace contract](../../../docs/rebuild/workspace-writing.md):

- The focused service and World home suite has 33 passing tests. Including the existing world-departure/checkpoint guard suite passed 158 tests with 1,632 assertions after startup was made to await the initial writing read. It covers repeated titles and durable membership, plans/direct/unassigned scenes, missing articles versus disputed scenes, split and closed/reopened sessions, unsaved edits, failed saves/retry, undo and alternatives, pending first scene links, first article failure/retry and held adoption, loose draft edits, generation/recovery, delayed reads, committed removal despite failed refresh, restoration, moves, ownership switches, world/version isolation, reader refresh and reconnect/persistent failure.
- The permanent scale test selects 1,000 scenes of 1,001 words, yielding 1,001,000 words. A focused local Bun run took about 229 ms for initial selection/projection and 16 ms for twenty edits to one scene. The edits made zero writing reads and reused the same unchanged scene projection. Timings describe this machine and runtime, not browser guarantees.
- World home app tests cover zero, current/reader labels, loading without a number, incomplete and approximate totals, failed whole reads, live split-session text, failed saves and Retry saves. Existing narrow 320/860px app cases and wide split cases run with this surface present. The mission lead owns the requested real Chromium reruns, including narrow and wide widths; they are not claimed here.
- Full app check passed with the requested temporary-directory and 4 GiB Node settings: TypeScript, Biome and 3,989 tests across 160 files, 254,360 assertions, zero failures. The first full run exposed the startup version-read race described above; the existing checkpoint-guard regression passed after fixing startup, without sleeps or relaxed assertions.
- `atelier check` and the staged scope/diff checks pass. No external probes, fixtures, generated files or private trial paths are committed.

Limits: complete saved reads still validate/project all current bodies; only live typing is incremental. The service retains partial usable projections for later Find but World home withholds an incomplete total. This item supplies no local count UI, Find interaction or download. Real Safari/phone behavior, live sync, deployed workers and browser dictionary equivalence are untested. Existing model/query counts and backup formats remain unchanged.
