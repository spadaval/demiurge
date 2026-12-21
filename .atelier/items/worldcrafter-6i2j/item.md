---
schema: atelier.item
schema_version: 3
id: worldcrafter-6i2j
title: Return to a writing direction and its previews after leaving the tab
status: changes_requested
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-vfow
implementers:
- thread:delegated-task:command%3Amcp%3Abadcd87d-f73e-46ce-92ad-4b44a3d2e621%3Adelegate-task%3A0b76bba2-bd63-4d1b-b555-aa3e7dc862b2
- thread:delegated-task:command%3Amcp%3Aa5f09bae-78c8-400b-92e2-9d5c68b96ce5%3Adelegate-task%3A2263743d-e231-4f2e-a001-2fd23d78bd19
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:17.861Z
---

## Goal

Keep Write & revise work in the current world across tab switches, panel collapse and editor remounts. A preview must never insert into another passage.

## Ready for review

- [x] Attach an independent pending review alongside a writing draft in one document. Remount both, retrieve their separate state without sending, and discard one without clearing the other or its guard. A test payload can stand in for Bookkeeping until worldcrafter-gs2x.

- [x] Keep the selected action, direction, target, streaming progress, completed drafts, errors and Stop reachable when returning to a scene, article or loose document. Test an unchanged reopen and both split orders without a second send or an extra live editor.
- [x] Recheck document, target text, block range, beat and alternative identity for Insert after passage and Keep as alternative. Refuse a changed or missing target, including an edit with the same block ID. Keep stale text copyable and discardable. Exercise failure and retry without duplicate insertion or provenance.
- [x] Use shared guards for offscreen work, including version checkout, world departure, browser reload, automatic checkpoints during writes and Trash. Make unfinished work reachable even after the tab closes or a target disappears. Verify explicit discard releases guards, equal IDs in another world remain isolated and readers cannot mutate.
- [x] Preserve the exact source of an anchored beat even when the excerpt is empty. Indicate pending work on the collapsed toolbar. From World home reopen the right tool directly, including Stop during a run.
- [x] Refuse removal during an affected operation. Allow it for idle tool work when other guards permit. Keep an offscreen recovery entry on World home with only restore guidance and discard while the source is in Trash. After restoration, offer copy or discard and refuse use of the old target. Test removal rollback and orphan cleanup.
- [x] Run `bun run check` in app.

## Scope

Provide shared ownership and cleanup for pending document tools. Keep existing presets and provenance. No cross-reload persistence of unsent work.


## Report

Write & revise now survives leaving its tab, collapsing the tools and moving the live editor between panes. World home returns directly to its direction, preview or Stop control. Idle work releases its document session; active requests and writes share the existing session and remain guarded offscreen.

`document-work.ts` supplies independent payload slots for the world/version/document lifetime. A pending-review test payload survives alongside writing work, including independent discard and guards. Actual Bookkeeping review retention remains worldcrafter-gs2x.

Insert and Keep recheck the canonical target text, IDs and block order, anchors, beat, active alternative, owner identity generations and Trash state. Reopening rechecks pending drafts without sending. Drafts retain the exact original canonical document, including anchored beat prose with an empty excerpt, and the saved assembled request. Changed targets remain copyable and discardable. Insert reserves one segment identity per request and retries the same document/provenance sidecars. Keep marks an attempt at the apparatus mutation, so failed saves flush the same alternative. No action infers freshness from editor object identity or a surviving block ID.

The shared guards cover world/version departure and browser unload. Active document work also guards automatic checkpoints and affected removal, including failures awaiting the session's retry. Idle work permits removal when the existing guards allow it. A failed removal preserves the work; successful removal withholds its payload and offers only restore guidance and discard on World home. Restoration leaves the old target invalid. Missing sources retain a discardable recovery entry. First-article adoption, responsive toolbar space and the shell's one-live-editor rule are preserved.

Validation:

- `bun test src/app/writing-work.test.tsx`: 52 passed, including memory and fake IndexedDB, real generation/session/storage, unchanged reopening for scenes/articles/loose documents, both split focus orders, streaming/errors/Stop and World home recovery. The reported same-ID Describe edit refuses both use actions. Immediate and sequential activation, failed document/provenance writes, session retry, further source edits and lost acknowledgements retain one inserted segment and one provenance annotation after reopening. Alternative retry, block ranges, empty-excerpt anchored beats, changed owners/alternatives, independent review payloads, removal rollback/restoration, orphan cleanup, two worlds and readers are covered.
- In `app`, the requested `export TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY` and `NODE_OPTIONS=--max-old-space-size=4096 bun run check`: typecheck, lint and 3,662 tests passed.
- `atelier check` and `git diff --check` passed. PRODUCT.md, DESIGN.md and `docs/rebuild/document-work.md` describe the contract and evidence.

Limits: work remains in memory until discard or browser reload; no automatic cross-reload draft restoration was added. Bookkeeping itself is not retained by this item. Responses are simulated locally with memory/fake IndexedDB; live providers, physical phones, Safari, deployed workers and cross-device sync were not tested. The parent owns Chromium integration trials at 320/860/1400, independent review and integration. No server, watch, build, deployment, external service, bypass, delegation, review, merge or push was initiated.

Next reviewer task: in a fresh reviewer thread, run `atelier review worldcrafter-6i2j` and review the shared branch against every Ready for review criterion, the mission decisions and `docs/rebuild/document-work.md`. Challenge the offscreen lifetime and independent payload guards; source checks after editor disposal, same-ID edits, beat/branch/owner changes and restoration; once-only insertion/provenance and alternative writes across failure, retry and acknowledgement loss; Trash rollback/orphans and reader/world isolation. Use the parent's Chromium integration evidence and record findings and verdict through Atelier. The parent arranges that independent reviewer; this implementation did not review or merge itself.
