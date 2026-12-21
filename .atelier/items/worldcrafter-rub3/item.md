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
- [x] Exercise the writer's live text in two panes and through tab close and reopen. Check one contribution per visible scene during unsaved typing, failed save, retry, undo, an alternative switch and creation with a held or failed first-link refresh. Follow edits in loose drafts and articles, including first prose through pending adoption, failure and retry. Never count them in the manuscript or show article prose as a loose draft.
- [x] Withhold unfinished generated text. A saved interrupted segment stays incomplete through reader refresh, writer reopen and failed recovery save. Keep the recovery barrier after Accept unwraps or changes the segment. Require a successful save and a fresh read of ready text before counting the recovered words. Test a new live generation and Stop. Reading the total must never open a document, repair a record or call a model.
- [x] Exercise delayed and failed reads, reconnect, moves, committed removal even when refresh fails, restoration, version change and another world with matching IDs. Prove stale reads and cached bodies cannot replace newer edits or restore hidden material. Reader refresh picks up another writer's saved changes without writing.
- [x] Measure a larger fixture. Show that rapid edits and ordinary autosaves to one scene do not reread the library or reprocess unchanged bodies, including single and split panes with equal timestamps. Keep text and selections out of durable workspace preferences. Include focused service and app tests, check narrow and wide layout and update PRODUCT.md and DESIGN.md. Run `bun run check` in `app`.

## Scope

Connect the two enablers through one workspace service. Preserve the classified pages and legacy aliases for Find. Overlay scene, article and loose draft sessions and the first unsaved article editor through adoption. Withhold stored generating segments until writer recovery saves and a fresh read confirms ready. Test a reader refresh and failed recovery save. Cover unsaved edits and failed saves, pending scene and article links, split and closed tabs, undo and alternative changes, delayed or failed reads, reconnect, moves, removal, restore, version and world changes. Reject stale completions. Make incomplete and approximate totals clear and recoverable. Avoid rereading the library per keystroke. Include app tests, a scale measurement and the product and design notes. Keep selection data out of persistent UI state.

## Report

Taken over after review 1-y2cr. Findings .1 and .2 hold: a failed snapshot adoption let a read-only session hide the article's newer draft, and pending first-scene links lacked the claimed coverage. The unadopted draft now owns its live prose and failed status until adoption. Permanent app tests exercise real `startProse` with both held and failed bible refreshes: four live words, one scene and no loose-draft duplicate before and after confirmation. The deferred .3 and .4 observations also hold; malformed-page repair failures now expose Retry saves without exposing the body, and the actions have a wrapping half-rem gap. Their record disposition remains with the lead.

World home retains the shared writer/current and reader/saved selection, incomplete and approximate states, permitted metadata and aliases, and scene-only totals. Confirmed lead repros are fixed in this revision:

- Interrupted recovery retains only its document's saved safe projection until a fresh ready read. Accept can remove or rename the segment wrapper, so a segment-ID-only barrier cannot authorize live prose. Both adapters cover unwrap, rename, repeated failed saves, failed confirmation reads, successful retry, reader refresh and live edits in another document. A genuinely new live stream remains distinct through autosave and Stop.
- A read releases its pending slot before publishing. Ready-subscriber refreshes and committed invalidations racing publication start and settle new reads. Persistent reconnect failure still settles without a loop.
- Ordinary saves publish the committed record through a workspace event and update only an already authorized body. Unchanged projections retain identity; timestamps never stand in for revisions. Ownership commits, document-list reads, recovery, reconnects, explicit reader refresh and version changes retain authoritative invalidation. A delayed read racing an actual save cannot restore the older body.
- Refresh stays mounted and focusable through loading and errors. Retry saves remains reachable through failed saves and failed confirmation reads. Successful retry moves focus to Refresh only while focus remains on Retry saves. Busy controls reject repeated activation. Incomplete rows explicitly label reading-order positions, distinguish unfinished generation from missing/invalid/disputed prose, and direct reader recovery requests to the writer without naming hidden owners.

Validation:

- Targeted service, World home, article and departure/checkpoint guard suites: 213 tests passed, zero failures. The updated retry tests additionally cover a failed confirmation read and focus moved away.
- The permanent 1,000-scene, 1,001,000-word test drives twenty edits plus six actual scheduled autosaves in single and split panes. A targeted Bun run measured 222.8 ms initial projection, 12.4 ms for the edits and 9.3 ms for autosaves: zero full writing reads across edits/saves, 5,994 unchanged projection identities reused across saves, no loading replacement, and identical save timestamps. These are local Bun measurements, not browser latency guarantees.
- Full app check with the requested temporary-directory and 4 GiB heap settings passed: TypeScript, Biome and 4,002 tests across 160 files, 254,478 assertions, zero failures.
- `git diff --check`, staged scope/diff checks, `atelier check` and `atelier check --staged` pass. Only the item record, implementation/tests and relevant product/design/contract notes are included.

The [workspace contract](../../../docs/rebuild/workspace-writing.md), PRODUCT.md and DESIGN.md describe the final behavior. The mission lead owns real Chromium integration and width reruns. No external probes or private trial paths are included.

Limits: until interrupted recovery is confirmed, other live edits in that same recovering document are also withheld from projections; other documents remain live. Full authoritative reads still validate/project the library. This item supplies no local count UI, Find interaction or download. Physical phone, Safari, live sync, deployed workers and browser dictionary equivalence remain untested. Existing model/query counts, editor recovery behavior and backup formats are unchanged.

### Responses

- 1-y2cr.1: fixed in e67b400f060ed8b91d3fb41bb37b8adaa8c35fd7
- 1-y2cr.2: fixed in e67b400f060ed8b91d3fb41bb37b8adaa8c35fd7
