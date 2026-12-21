---
schema: atelier.item
schema_version: 3
id: worldcrafter-gs2x
title: Return to an unfinished Bookkeeping review without running it again
status: changes_requested
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-kd6e
- worldcrafter-6i2j
implementers:
- thread:delegated-task:command%3Amcp%3A098a6f77-9cba-428f-a267-f906a953b5d8%3Adelegate-task%3A0dd6f5f4-6b0e-4c71-8a7c-a302650f15d0
- thread:delegated-task:command%3Amcp%3A3e530b3e-8668-4109-9521-41f51e1afca7%3Adelegate-task%3A976718fc-23a5-4301-bae3-d1300b9f7fb1
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:18.410Z
---

## Goal

Retain pending suggestions and their original approval checks in the same workspace, even when the last visible editor for that document unmounts.

## Ready for review

- [x] A writer returning during collection, review or Apply can see pending status and reach Stop or the same result. Returning never starts a second request or write. Keep opt-in limits intact.
- [x] Use the same recovery entry and Trash rules as worldcrafter-6i2j. Protect active operations, hide idle removed material, allow explicit discard and refuse a restored or superseded review. Verify release of departure guards.
- [x] Run `bun run check` in app.

## Scope

Use the shared document work lifetime and the guarded Bookkeeping action. No new saved sessions, durable background tasks or repeated model calls on return.

## Report

Bookkeeping no longer loses a review or cancels a manual request when its last
visible toolbar disappears. Its world/version/document slot retains the original
review, immutable approvals, suggestion states, progress, Stop and errors. Active
collection and Apply hold the existing session; idle reviews release their editor
and recheck a replacement session against the original content, branch, owner and
field guards. Return never sends or writes. The existing toolbar marker and
World home recovery now use the real Bookkeeping payload, with the current owner
title and the Article route for articles.

Pending reviews guard world/version departure and browser unload even offscreen.
Active operations also guard checkpoints and affected Trash requests. Trash now
checks active affected documents synchronously before its serialized read, through
both the writer action and the direct command guard, then rechecks the complete
graph before removal. A click during a held Apply cannot wait and remove the
source after Apply settles. Unrelated documents remain removable. Idle removal
withholds suggestions; restoration invalidates the old approval, and a fresh
review clears its removal notice. A failed removal preserves the original review
and approval. Missing work retains the shared discard recovery path.

Discard affects only Bookkeeping and refuses while busy. Applying or dismissing
every suggestion releases pending guards. Auto remains off until selected. Its
three-run allowance, 60-second cooldown, last fingerprint and consent survive
remounts and discard. Unmount and pagehide cancel idle timers; returning does not
schedule anything. An automatic run still observes source edits while offscreen.

The shared page lifetime invalidates old approvals and late callbacks even without
a mounted toolbar. A restored page permits deliberate fresh review. This also
fixes worldcrafter-61he's factual messaging regression: unchanged source shows the
page-cache explanation rather than claiming changed prose. Its backlog record is
left for the lead. The existing guarded approval/receipt implementation and tool
lists are unchanged. No saved review sessions or durable background work were
added. PRODUCT.md, DESIGN.md and docs/rebuild/document-work.md describe the result.

Validation: the original 21 Bookkeeping cases remain, with 32 new regressions
(53 total). The additions cover memory and fake IndexedDB for scene/article
last-tab closure and replacement sessions, collection finishing offscreen and
Stop on return, held Apply acknowledgements with one commit, immediate affected
Trash refusal through both entry points, unrelated removal, idle Trash/restore,
failed-removal rollback, superseded callbacks, independent Write & revise discard,
Home routing, collapsed markers, page restoration and fresh review, Auto cooldown
and cap across remount and discard, offscreen automatic cancellation, world
isolation and reader refusal. Existing Write & revise, approval and Trash suites
remain intact. The final `bun run check` in app passed typecheck, Biome and
3,737 tests across 150 files (237,944 assertions), using
`export TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY` and
`NODE_OPTIONS=--max-old-space-size=4096`. `atelier check` validates the records
and descriptors, and the staged diff passes `git diff --check`. The suite emits
React act warnings in Trash app tests but exits successfully. The staged code,
docs and item record were reviewed for scope before commit.

Limits: these are local automated tests with simulated responses, memory storage
and fake IndexedDB. The lead owns Chromium and integration trials at 320, 860 and
1400 pixels. The read-only baseline logs at /tmp/b62u-trials/writer3-bk-{away,auto,
paired,restored,busy,queued}.log informed the regressions; none of those scripts
was run or edited. Live providers, phones, Safari, deployed workers and cross-device
sync remain unverified. No server, watch, build, deployment, external service,
bypass, delegation, independent review, merge or push was initiated.

Exact next reviewer task: In a fresh independent reviewer thread on this branch,
run `atelier review worldcrafter-gs2x`. Read every Ready for review line, mission
worldcrafter-b62u and its decisions.md, PRODUCT.md, DESIGN.md and
`docs/rebuild/document-work.md`. Challenge the retained review across collapse,
tab navigation, last-tab closure, replacement editors and split panes for scenes
and articles; return from Home directly to the correct tool and owner with no
extra requests or writes. Hold first responses and Apply acknowledgements;
verify Stop, once-only Apply status and offscreen departure/checkout/unload and
checkpoint guards. Click affected Trash through writer and direct commands while
Apply is queued or held, require refusal before settlement, and allow unrelated
removal. Verify idle Trash withholding, rollback, restoration, stale callbacks,
fresh review, independent discard, guard release and Auto's opt-in three-run cap
and 60-second cooldown across remount and discard. Verify browser restoration
never claims unchanged prose was edited. Preserve worldcrafter-kd6e's receipt,
reconnect, source/field/identity guarantees and the existing tool vocabularies.
Run the focused suites and `bun run check` in app with the specified TMPDIR and
NODE_OPTIONS, inspect the lead's Chromium evidence for this revision, and record
findings and verdict through Atelier. Leave worldcrafter-61he backlog settlement,
integration and merging to the lead.
