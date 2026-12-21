---
schema: atelier.item
schema_version: 3
id: worldcrafter-6i2j
title: Return to a writing direction and its previews after leaving the tab
status: in_review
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

- [x] Keep the selected action, direction, target, streaming progress, completed drafts, errors and Stop reachable when returning to a scene, article or loose document. Test an unchanged reopen and both split orders without a second send or an extra live editor. If the selected beat disappears, require an explicit replacement or Free direction without clearing other work. While annotations load, retain the original selected source and refuse edits that would retarget it.
- [x] Recheck document, target text, block range, beat and alternative identity for Insert after passage and Keep as alternative. Refuse a changed or missing target, including an edit with the same block ID. Keep stale text copyable and discardable. Exercise failure and retry without duplicate insertion or provenance. Include the complete anchored-block list for an unanchored beat and all versions of relevant alternatives. A pre-mutation refusal must keep its original fingerprint; only our own synchronous mutation may advance it for a save retry.
- [x] Use shared guards for offscreen work, including version checkout, world departure, browser reload, automatic checkpoints during writes and Trash. Make unfinished work reachable even after the tab closes or a target disappears. Verify explicit discard releases guards, equal IDs in another world remain isolated and readers cannot mutate.
- [x] Preserve the exact source of an anchored beat even when the excerpt is empty. Indicate pending work on the collapsed toolbar. From World home reopen the right tool directly, including Stop during a run.
- [x] Refuse removal during an affected operation. Allow it for idle tool work when other guards permit. Keep an offscreen recovery entry on World home with only restore guidance and discard while the source is in Trash. After restoration, offer copy or discard and refuse use of the old target. Test removal rollback and orphan cleanup.
- [x] Run `bun run check` in app.

## Scope

Provide shared ownership and cleanup for pending document tools. Keep existing presets and provenance. No cross-reload persistence of unsent work.


## Report

Write & revise now refuses stale beat and alternative targets without trapping the writer or adopting intervening changes. The mission lead required this revision before merge despite round 2 approval. All four deferred findings `2-0y34.5` through `.8` hold; none of their records were settled.

- `.5`: deleting the selected beat left its ID in the slot while the selector vanished or displayed Free direction. The selector now retains a visibly unavailable choice even when no beats remain. Send refuses until the writer explicitly chooses another beat or Free direction. The direction, drafts, retained excerpt and independent Bookkeeping payload remain intact. Nothing automatically changes the requested intent.
- `.6`: selection capture could stamp the controller's uninitialized empty anchors and branches. Captures made during loading now retain only the canonical source and range. The complete fingerprint is made after annotations load, only if that source and removal revision still match. An intervening edit remains refused until Clear excerpt and deliberate reselection; it cannot become a new target through a transformed cursor. Send stays disabled while loading. Clear and Discard suppress the selection across load completion.
- `.7`: the post-await branch-only fingerprint update ran even after a pre-mutation refusal. It also could adopt concurrent versions after our own mutation. The controller now supplies the exact synchronous mutated apparatus before notifications and saving. Only that callback marks Keep consumed and advances the expected fingerprint. Relevant branch fingerprints include their versions, detecting additions to an existing inactive branch as well as creation of a new branch. A refused attempt remains immutable on a second Keep or Insert; a consumed attempt can only flush its existing save.
- `.8`: an unanchored beat captured metadata and the insertion paragraph without recording the beat's complete anchored-block list. The fingerprint now includes that list, so anchoring an earlier paragraph invalidates both outgoing assembly and later Insert even when the insertion paragraph is unchanged.

The prior round's selection, explicit discard, first-save ordering, Trash/restoration, recovery routing, shared guards, independent slots and retry fixes remain in place. The first 71 focused tests are retained. No Bookkeeping runtime or approval boundary changed; independent Bookkeeping payload and guard behavior remain tested. PRODUCT.md, DESIGN.md and `docs/rebuild/document-work.md` describe the corrected behavior.

Validation:

- `bun test src/app/writing-work.test.tsx`: 95 passed, including 24 new cases across memory and fake IndexedDB. The new cases cover missing selected beats with and without other beats; preserved directions, drafts and independent reviews; unchanged/edited selections and Clear/Discard during held annotation reads; concurrent new/existing inactive branches; changes after our own mutation but before Keep receives its result; an unanchored beat gaining earlier prose before use and during assembly; and a valid failed-Keep retry followed by once-only Insert and provenance.
- Running those 24 cases against the prior runtime produced 22 failures and two passing valid-retry controls. The revised runtime was restored immediately afterward. The original 71 tests also pass with the revised implementation.
- In `app`, `export TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY` followed by `NODE_OPTIONS=--max-old-space-size=4096 bun run check`: typecheck, Biome (417 files) and 3,705 tests across 150 files passed. The full run emitted React `act` warnings in other app suites; the focused run was clean.
- `atelier check`, `atelier check --staged`, `git diff --check` and `git diff --cached --check` passed. The staged scope contains only the three runtime files, focused regressions, PRODUCT.md, DESIGN.md, `docs/rebuild/document-work.md` and this Report/review target update.

Limits: these are local automated tests with simulated responses, memory storage and fake IndexedDB. The lead's read-only `/tmp/b62u-trials/guard.test.tsx` confirmation corroborates `.7` and `.8` on the previous revision; this task neither ran nor changed that probe. The lead owns integration trials at 320/860/1400 and arranging independent round 3 review. Live providers, physical phones, Safari, deployed workers and cross-device sync remain unverified. Unsent work remains in memory until discard or browser reload. Actual retained Bookkeeping reviews and word comparisons remain separate items (`worldcrafter-gs2x` and `worldcrafter-z2ab`). No server, watch, build, deployment, external service, bypass, delegation, independent review, merge or push was initiated.

Exact next reviewer task: Run `atelier review worldcrafter-6i2j` in a fresh independent reviewer thread on this existing branch for round 3. Read every Ready for review line, mission `worldcrafter-b62u/decisions.md`, both prior reviews and `docs/rebuild/document-work.md`. Review the complete item and challenge the delta since `724f3e716476`, especially `2-0y34.5` through `.8`: delete the only selected beat and one of several, verify no silent fallback and preserve direction/drafts/independent review while choosing Free direction; hold annotation reads with saved anchors and branches, verify unchanged selection succeeds, edits remain refused, and Clear/Discard do not recapture on load completion; inject a new inactive branch or another version of an existing branch during Keep, retry twice and verify immutable refusal, then inject a change after our own mutation and confirm it cannot authorize Insert; anchor an earlier paragraph to an originally unanchored beat before Insert and during request assembly. Rerun all 95 focused tests and the required full check with the specified TMPDIR and NODE_OPTIONS. Preserve first saves, explicit selection/discard, offscreen and split recovery, Stop, Versions/departure/Trash guards, independent Bookkeeping boundaries, and once-only failed-save retries/provenance. Inspect the lead's integration evidence for this revision, record findings and verdict through Atelier, and leave all deferred record settlement and merging to the lead.

### Responses

- 1-kort.1: fixed in e80b4384441cc43c351f9fd577535e298d2781c1
- 1-kort.2: fixed in e80b4384441cc43c351f9fd577535e298d2781c1
- 1-kort.3: fixed in e80b4384441cc43c351f9fd577535e298d2781c1
- 1-kort.4: fixed in e80b4384441cc43c351f9fd577535e298d2781c1
