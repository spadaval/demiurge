---
schema: atelier.item
schema_version: 3
id: worldcrafter-kd6e
title: Keep newer summaries and prevent duplicate facts when applying Bookkeeping suggestions
status: changes_requested
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-g7yj
implementers:
- thread:delegated-task:command%3Amcp%3A1c1e364e-b63b-448b-bef2-7d8761273f65%3Adelegate-task%3Aedf6849f-3e33-429a-b84e-02c1c8e8d646
- thread:delegated-task:command%3Amcp%3Afea14243-1bf8-4ff6-9b4f-7c2edb33c10f%3Adelegate-task%3Ae40c1447-9d2f-4949-9bed-bff426ade942
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:02.007Z
---

## Goal

Apply one reviewed change to its original target once. In the current app an old article review can overwrite a newer saved summary. Preparing the same accepted fact or discrepancy again allocates a second ID.

## Ready for review

- [x] Build each immutable plan from the Bookkeeping suggestion’s typed StoryCommand. Cover updateScene, setArticleMetadata, addFact and addOpenQuestion without passing them through the staged tool parser. Verify the generic proposal allowlist and the tools offered by Scratchpad Process both stay unchanged.

- [x] Use the shared story proposal field, identity and effect checks for a single suggestion. Bind the exact command and its references to the review. Test a scene and each article family, inferred facts and discrepancies. Keep independent suggestions separately actionable. Refusing or dismissing writes nothing.
- [x] Test the newer summary before Apply and while queued, including an unfinished field draft. Refuse changed prose, equal-text alternative switches, detached or recreated owners, stale subjects, Trash, Scratchpad and stale callbacks at the write boundary. Keep notes and unrelated edits intact.
- [x] Exercise memory and IndexedDB, a connection reopening mid-write, double Apply, failed writes, lost acknowledgements and retry. Verify one stored effect at most, active views refreshed, no silent retargeting, and visible recovery with the writer’s newer text preserved.
- [x] Cover the app action through a simulated review. Keep automatic review off by default and bounded when enabled. Check existing saved Process reviews and tool restrictions. Update the proposal documentation and product guidance.
- [x] Use one active story snapshot for the subject, queries and suggestions. Test an edit during inference. Keep removed material out of further sends. Before writing, compare the identity markers for the source, targets, linked records and their Trash records. Remove and restore an owner or reference without changing its fields. Refuse the old review even if no intermediate refresh observed removal. An unrelated removal must not invalidate the review.
- [x] Run `bun run check` in app.

## Scope

From Bookkeeping review and the live editor through the story writer. Keep existing commands, explicit per-suggestion approval and local storage formats. No broader model tools or new background inference.


## Report

Bookkeeping applies one immutable reviewed command to its original target once.
Newer saved or unfinished summaries survive stale Apply, and receipt-based retry
cannot create another fact or discrepancy. Round 2 also restores reviews in
worlds containing Trash and permits fresh reviews after browser page restoration.

Round 1 findings and the lead's additional reproduction:

- **1-t75n.1:** The private query adapter now saves the canonical story. Queries
  still derive an active projection; neither serialization nor saving accepts
  that projection. Active identity enumeration no longer calls the serializer
  or `_unsafeUnwrap`. Availability checks return typed storage errors, including
  during the final response. The private adapter closes in `finally`. The UI
  releases its running state and operation guard on failures and shows recovery.
- **1-t75n.2:** Explicit targets and new references must be active. Pre-existing
  canonical relationships may remain suspended, including scene actors,
  viewpoint, drives and facts, open-question subjects and candidate touches.
  Their identities, fields and present Trash markers remain guarded. Related
  document markers are included. Candidate cycles revisit newly discovered
  candidate fields. Restoring a hidden link or cycling its marker invalidates
  the old approval; unrelated removals leave the approval actionable. Apply
  preserves the canonical suspended links.
- **1-t75n.3:** The frozen live prose paragraph has a valid block ID. The
  regression inspects actual `role: tool` messages: `show` reports six words
  from the unsaved editor, rather than the older stored manuscript or an invalid
  content error. The finding's claims about `mentions` and `scenes` reading
  manuscript prose do not hold: they query Bible text and relationships. Their
  existing behavior and the offered tool lists remain intact.
- **1-t75n.4:** Completion captures the current session and active alternative
  through `liveRef`, so an equal-text alternative switch during inference stays
  visibly stale and Apply is disabled. The lead retains settlement of deferred
  findings; no deferred finding was dropped here.
- **Page restoration:** Each departure advances a lifetime counter, cancels
  inference and invalidates the existing review. Persisted `pageshow` permits a
  fresh run without resetting that counter. An approval waiting on reconnect
  remains invalid after restoration, even when fields have identical text.
  Late inference callbacks cannot replace a fresh result. Live summary typing
  survives the old refusal and still blocks a new Apply until resolved.

The original immutable typed plans, attributable atomic application receipts,
queued/reopened write checks, independent suggestions and visible retry remain.
Generic proposal offers, Scratchpad `PROCESS_TOOLS`, saved Process validation,
automatic review defaults and all existing bounds are unchanged. The design is
in [story-proposals.md](../../../docs/rebuild/story-proposals.md), PRODUCT.md
and DESIGN.md.

Evidence:

- [bookkeeping.test.ts](../../../app/src/agent/bookkeeping.test.ts) covers both
  memory and fake-indexeddb across scene and all three article subjects, with
  unrelated Trash present before review, removal between turns and removal
  during the final response. Captured tool replies omit hidden IDs, names,
  notes and manuscript prose, including suspended question/candidate links.
  Initial live prose and field baselines remain frozen during inference.
- [bookkeeping-approval.test.ts](../../../app/src/agent/bookkeeping-approval.test.ts)
  covers suspended scene, question and candidate links, restoration cycles,
  related document markers and candidate cycles on both adapters. It also keeps
  the existing newer-writing, lost-acknowledgement, retry, identity and receipt
  regressions. Hidden endpoints cannot be introduced as new references.
- [bookkeeping.test.tsx](../../../app/src/app/bookkeeping.test.tsx) covers fresh
  runs after persisted page restoration, old callbacks settling afterward,
  approvals held across reconnect/restoration, preserved live drafts, the
  equal-text inference switch and recovery after both a final-response removal
  and an unexpected read failure. Fresh reviews can apply once valid.
- Full `bun run check` passed: TypeScript, Biome over 412 files and **3,465 tests
  across 147 files**, zero failures. This round adds 58 regression cases. The
  command used `TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY` and
  `NODE_OPTIONS=--max-old-space-size=4096`. Existing React `act(...)` warnings
  remain tracked by `worldcrafter-d93c`.

Limits: these are local simulated-provider, memory and fake-indexeddb results.
Inference conservatively stops if any captured active record is removed or
recreated, so no further send can expose it. A completed approval only guards
its affected identities and is not revoked by an unrelated removal. The lead
reported 54 initial Chromium passes and the subsequent negative controls; this
round makes no new browser claim. No browser work, server, watch, build,
deployment, external service, bypass, delegation, independent review, merge or
push was performed. Pending reviews remain in memory; retention across
navigation is separate work.

Next reviewer task: use Agent Factory, run `atelier status` and
`atelier review worldcrafter-kd6e` in a fresh reviewer thread, and review round 2.
Recheck 1-t75n.1–3 against the implementation and tool-role evidence; also check
1-t75n.4 and persisted pagehide/pageshow with old approvals held across reconnect
and old inference callbacks finishing after a fresh run. Verify hidden records
stay out of query answers while canonical links and relevant Trash generations
remain protected, unrelated removals preserve completed approvals, all existing
newer-writing/receipt guarantees hold, and Process/tool lists/automatic bounds
remain compatible. The lead should rerun its 54 Chromium trials and the unrelated
Trash, final-response and page-restoration controls at 320/860/1400px against the
submitted head before the independent verdict.

### Responses

- 1-t75n.1: fixed in d07ac426bdef09960d8e9a8776c7941615a0638b
- 1-t75n.2: fixed in d07ac426bdef09960d8e9a8776c7941615a0638b
- 1-t75n.3: fixed in d07ac426bdef09960d8e9a8776c7941615a0638b
