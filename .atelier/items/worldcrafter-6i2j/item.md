---
schema: atelier.item
schema_version: 3
id: worldcrafter-6i2j
title: Return to a writing direction and its previews after leaving the tab
status: approved
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-vfow
implementers:
- thread:delegated-task:command%3Amcp%3Abadcd87d-f73e-46ce-92ad-4b44a3d2e621%3Adelegate-task%3A0b76bba2-bd63-4d1b-b555-aa3e7dc862b2
- thread:delegated-task:command%3Amcp%3Aa5f09bae-78c8-400b-92e2-9d5c68b96ce5%3Adelegate-task%3A2263743d-e231-4f2e-a001-2fd23d78bd19
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
- thread:delegated-task:command%3Amcp%3A098a6f77-9cba-428f-a267-f906a953b5d8%3Adelegate-task%3A81129b61-d013-4f77-850b-49e10f066c9f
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

Write & revise keeps requests attached to the passage the writer selected, including before Send and after navigation or delayed assembly. Discard now clears the visible quote and releases only its own guards. Restoration preserves old drafts for copy or discard while allowing fresh work without a second discard. World home uses the current owner title and opens articles through their World Article sheet.

Round 2 fact-check: all four blockers in `reviews/1-kort.md` hold. The source confirms the unconditional hidden selection effect and live-quote fallback (1), the bible notification using an older document list (2), slot-wide invalidation surviving per-draft discard (3), and the hidden beat excerpt, unanchored rewrite target, and unconditional save-retry message (4). Finding `1-kort.5` also holds: pending recovery previously bypassed owner titles and article routing. All five are addressed here; the deferred finding remains unsettled for the lead to verify. No deferred records were settled.

Selection captures its canonical source, range, order, anchors, active alternative and removal revision while the tool is visible. Passive selection does not become pending work. Hidden tools cannot capture or replace an excerpt. Clear excerpt and Discard suppress the current selection, and only the retained quote is rendered and sent. Changed captures are visibly refused with the direction preserved; a surviving block ID or transformed cursor cannot retarget them. Send checks the capture before preparing, rechecks ownership and the source after assembly, and checks the live fingerprint synchronously at dispatch. Inputs stay fixed during the request, with Stop reachable. Draft beat omits an unrelated excerpt from the packet and quote. Unanchored beats offer no Keep target, but still retain their beat for insertion validation.

Confirmed removal advances a revision retained by each draft and selection. Clearing a warning or discarding a slot never rolls that revision back. An empty idle slot is not invalidated. Per-draft discard clears a stale capture and refusal while preserving direction; a new request can also coexist with a retained unusable old draft. Bible-only notifications cannot infer missing documents from a stale document list during creation. Refreshed document lists still invalidate real orphans. Failed removal preserves the working state. Independent tool slots, active operation guards and failed-save retries retain their existing behavior.

Insert and Keep preserve canonical source and owner checks, reserved effect identities and retry behavior. The UI disables stale target actions while keeping Copy and Discard. A refusal before apparatus mutation reports its actual reason; only a mutation awaiting save offers to retry the same attempt. Existing no-duplicate insertion/provenance and alternative-save tests still pass.

Validation:

- `bun test src/app/writing-work.test.tsx`: 71 passed. Nineteen new regressions cover the reported discard/collapse cases, stale inline and block-range excerpts before Send and after reopening, reorder without text changes, a held real request-store save during assembly, visible refusal and disabled preview actions, anchored and unanchored beats with an unrelated second-paragraph excerpt, creation refresh ordering, idle-slot restore, per-draft discard and fresh requests alongside invalid drafts, mixed-beat refusal and a changed source during controller setup. Outgoing fetch packets are asserted directly. Existing recovery cases now assert owner titles and the actual World Article route through both split focus orders.
- In `app`, `export TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY` followed by `NODE_OPTIONS=--max-old-space-size=4096 bun run check`: typecheck, Biome and 3,681 tests across 150 files passed.
- `atelier check`, `atelier check --staged` and `git diff --check` passed. The staged scope contains only this item's runtime changes, regressions, PRODUCT.md, DESIGN.md, `docs/rebuild/document-work.md` and this Report.

Limits: these are local automated tests with simulated responses, memory and fake IndexedDB. The lead's offline Chromium trials against `085b37e` corroborated the original failures at 320/860/1400 px; they do not verify this fix. The lead owns Chromium reruns and arranging independent review. The disposable browser scripts were neither run nor edited. Live providers, physical phones, Safari, deployed workers and cross-device sync were not tested. Unsent work remains in memory until discard or browser reload. Actual retained Bookkeeping reviews and word comparisons remain separate items (`worldcrafter-gs2x` and `worldcrafter-z2ab`). No server, watch, build, deployment, external service, bypass, delegation, independent review, merge or push was initiated.

Exact next reviewer task: Run `atelier review worldcrafter-6i2j` in a fresh reviewer thread on this existing branch. Review round 2 against every Ready for review line, mission `worldcrafter-b62u/decisions.md`, `reviews/1-kort.md`, and `docs/rebuild/document-work.md`. Fact-check the responses to 1-kort.1–4 and the still-unsettled 1-kort.5 fix. Challenge selection-to-request consistency before Send, after reopen, during delayed assembly and after same-ID/range edits; explicit discard with an editor selection, Clear excerpt then collapse, and an unrelated second-paragraph excerpt with Draft beat; first scene/article creation ordering; empty-slot Trash restore, per-draft discard and fresh work beside old invalid drafts; late Keep refusal versus save retry; and current owner titles and Article routes. Preserve and rerun held/completed recovery, both split orders, Stop, Versions protection, independent slots, active guards and once-only failed insert/alternative retries. Use the lead's new Chromium evidence at 320/860/1400 for this revision, record findings and verdict through Atelier, and leave deferred record settlement to the lead.

### Responses

- 1-kort.1: fixed in e80b4384441cc43c351f9fd577535e298d2781c1
- 1-kort.2: fixed in e80b4384441cc43c351f9fd577535e298d2781c1
- 1-kort.3: fixed in e80b4384441cc43c351f9fd577535e298d2781c1
- 1-kort.4: fixed in e80b4384441cc43c351f9fd577535e298d2781c1
