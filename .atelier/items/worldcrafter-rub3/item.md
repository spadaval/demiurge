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
- thread:delegated-task:command%3Amcp%3A628e6bde-8259-4035-b478-fb46cba7805c%3Adelegate-task%3A321ec8ae-8a04-4ab3-9d73-3b43786a63c2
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
- [x] Exercise the writer's live text in two panes and through tab close and reopen. Check one contribution per visible scene during unsaved typing, failed save, retry, undo, an alternative switch and creation with a held or failed first-link refresh. Follow edits in loose drafts and articles, including first prose through pending adoption, failure and retry. Never count them in the manuscript or show article prose as a loose draft. Retire Retry saves after confirmed automatic or external recovery, keeping focus local only while it remains on the disappearing action.
- [x] Withhold unfinished generated text. A saved interrupted segment stays incomplete through reader refresh, writer reopen and failed recovery save. Keep the recovery barrier after Accept unwraps or changes the segment. Require a successful save and a fresh read of ready text before counting the recovered words. Test a new live generation and Stop. Reading the total must never open a document, repair a record or call a model.
- [x] Exercise delayed and failed reads, reconnect, moves, committed removal even when refresh fails, restoration, version change and another world with matching IDs. Prove stale reads and cached bodies cannot replace newer edits or restore hidden material, including tab close during asynchronous save validation, overlapping reads and out-of-order saves. Reader refresh picks up another writer's saved changes without writing.
- [x] Measure a larger fixture. Show that rapid edits and ordinary autosaves to one scene do not reread the library or reprocess unchanged bodies, including single and split panes with equal timestamps. Keep text and selections out of durable workspace preferences. Include focused service and app tests, check narrow and wide layout and update PRODUCT.md and DESIGN.md. Run `bun run check` in `app`.

## Scope

Connect the two enablers through one workspace service. Preserve the classified pages and legacy aliases for Find. Overlay scene, article and loose draft sessions and the first unsaved article editor through adoption. Withhold stored generating segments until writer recovery saves and a fresh read confirms ready. Test a reader refresh and failed recovery save. Cover unsaved edits and failed saves, pending scene and article links, split and closed tabs, undo and alternative changes, delayed or failed reads, reconnect, moves, removal, restore, version and world changes. Reject stale completions. Make incomplete and approximate totals clear and recoverable. Avoid rereading the library per keystroke. Include app tests, a scale measurement and the product and design notes. Keep selection data out of persistent UI state.

## Report

Taken over on the shared item branch after review 2-vw03. Both important findings hold. The earlier implementation awaited the version check before invalidating a save's superseded body, allowing tab close or an older coherent read to republish text newly enclosed in a private writer note. Retry saves also remembered a failed manual attempt after the service had recovered independently.

The save service now invalidates an overlapping read before any asynchronous version check. An incremental save marks its document as awaiting validation immediately. Its live editor remains usable; after close, its superseded saved projection is withheld and the affected view is incomplete until validation settles. Other documents stay live. Per-document tickets reject older saves, including an older version failure after a newer success. Committed ownership changes, refresh, suspension and failed or changed version checks cannot revive an obsolete confirmation. Ordinary saves retain the incremental path and unchanged projection identities.

Retry saves now follows a ready service view without failed or pending saves rather than only its own click handler. Automatic retry, a save from an open session and a later successful confirmation read retire it after a failed manual attempt. It stays mounted through pending saves, failed reads and busy attempts. A layout effect transfers focus to Refresh before removal only when focus remains on Retry saves; focus elsewhere stays there. An in-progress save does not claim recovery. Unrelated unsaved edits remain live and do not keep the obsolete retry action around.

Previous behavior remains covered: pending first-scene links, first article prose through failed adoption, malformed-page repair, interrupted generation through unwrap or rename, confirmed recovery reads, reader refresh, live generation and Stop, removal, reconnect, split panes, departure guards and equal-timestamp saves. The [workspace contract](../../../docs/rebuild/workspace-writing.md), PRODUCT.md and DESIGN.md describe the resulting behavior. Deferred finding dispositions remain with the lead.

Validation:

- Targeted writing, World home, article and departure/checkpoint guard suites: 235 tests passed, zero failures, 2,427 assertions. Sixteen new service cases cover memory and fake IndexedDB, a closed private note with held validation or an overlapping pre-save read, successful/changed/unavailable identity, newer saves, delayed saves in another document, refresh, removal with failed reading and suspension. Six new app cases cover automatic retry, a save from the other pane while a loose draft remains unsaved, and confirmation-read recovery with focus retained or moved away. Existing tests cover repeated activation and busy controls.
- The permanent 1,000-scene, 1,001,000-word fixture still drives twenty edits and six scheduled autosaves in single and split panes. The targeted run measured 237.3 ms initial projection, 12.2 ms for edits and 9.2 ms for autosaves: zero full writing reads during edits/saves and 5,994 unchanged projection identities retained across saves with equal timestamps. These are local Bun measurements, not browser latency guarantees.
- Full app check with the requested temporary-directory and 4 GiB heap settings passed: TypeScript, Biome and 4,024 tests across 160 files, 254,653 assertions, zero failures.
- `git diff --check`, staged scope/diff inspection, `atelier check` and `atelier check --staged` pass. Only this item record, the implementation/tests and the three relevant contract/product/design notes are staged. The staged diff contains no private paths or external probe references.

Limits: a closed document awaiting save validation temporarily contributes no projection, so its affected total is incomplete. An open editor and other documents remain live. Interrupted recovery still withholds all live edits in that recovering document until a saved ready read confirms it. Full authoritative reads still validate/project the library. The mission lead owns independent Chromium integration and width reruns. Physical phone, Safari, live sync and deployed workers remain untested. No external probes, private trial paths or deferred record changes are included. No review, merge, push, live services, server, build or delegation was performed.

### Responses

- 1-y2cr.1: fixed in e67b400f060ed8b91d3fb41bb37b8adaa8c35fd7
- 1-y2cr.2: fixed in e67b400f060ed8b91d3fb41bb37b8adaa8c35fd7
- 2-vw03.3: fixed in 2241f4f27cd54d12afe8c25e6f1ae9a07bb6d187
- 2-vw03.4: fixed in 2241f4f27cd54d12afe8c25e6f1ae9a07bb6d187
