---
schema: atelier.item
schema_version: 3
id: worldcrafter-t0jq
title: Review a set of story changes and return to it after interruption
status: changes_requested
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-t6ke
- worldcrafter-70wn
implementers:
- thread:delegated-task:command%3Amcp%3Adb11e3b9-bd83-4f03-bf8e-062cea705b56%3Adelegate-task%3A7555cc5b-4cf7-4ef2-9722-f9da8ad8d19a
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:23:51.059Z
---

## Goal

Give writers a readable review of the exact proposed records, changed fields and relationships, including what depends on what. Make a saved review reachable after reload.

## Done when

- [x] Use a simulated set to test review, explicit acceptance, decline, retry and reopen through the app. Pending and failed saves, stale fields and already applied sets have distinct messages and usable focus.
- [x] Check keyboard, narrow layouts, split panes, readers, switching worlds and Versions during acceptance. Show no raw arguments as the primary explanation. Update PRODUCT.md and DESIGN.md.
- [x] Register open reviews and in-flight writes with the shared guard from worldcrafter-70wn. Verify refusal before and after flush. Closing a saved review releases the guard. After checkout or a world switch, stale callbacks cannot accept and reopening reads only current records.
- [x] Run `bun run check` in app.

## Scope

Reusable review UI and service tested with a seeded proposal. Process supplies the first producer in worldcrafter-cpz8. No change to ordinary discussion policy.

## Report

Saved story reviews are reachable on World home and Scratchpad, including after
reload, without adding demo records or a Process producer. The reusable
`SavedStoryReviews`, `StoryReviewPanel` and `StoryReviewContents` show actual
before/after fields, canonical defaults, relationships with identity-qualified
names, explicit clearing and dependency order. Existing records show only
changed fields. Native disclosures retain the chosen source and model. Readers
can inspect without decision controls. Pending, collecting, failed, stopped,
applied and declined attempts have distinct explanations.

`services.reviews` owns view capabilities and registers open controls with
`services.reviewWork.open`. It also supplies guarded staging for Process to use
later. Stage, accept and decline keep the operation guard until settlement;
closing controls does not release a pending operation. Each effect lifetime
opens its own capability, including under React Strict Mode. Escape, close,
page departure, provider-root unmount and changed world/version invalidate old
callbacks. The active stored version is reread inside the writer queue. A new
workspace reopens from its own current records.

Both decisions compare the private displayed proposal with the validated record
inside the writer queue. The Ada/Bea regression preserves identical proposal ID,
createdAt and updatedAt, holds a replacement ahead of the decision, and verifies
that both acceptance and decline refuse it. A read after the replacement queues
still sees Ada, but cannot authorize Bea. Reopening reads Bea. Headless ID-only callers also pin
their pre-queue read; UI controls supply the earlier displayed copy. Matching
terminal outcomes remain idempotent. A final callback check immediately before
the storage batch also catches close during asynchronous story-write
preparation. Unrelated edits survive, and a committed edit whose acknowledgement
was lost can be retried without another write.

Local decisions use `createProposalDecisions(storage)` without a provider or
configured model. Storage failures report that confirmation failed, since a
commit may already have happened; retry reads the recorded outcome. Invalid
imports remain inert diagnostics. `listProposals` keeps valid siblings
available, and `proposalInventory` reports the unavailable records without
relaxing individual validation. PRODUCT.md, DESIGN.md and the proposal contract
describe the shipped behavior and the Process integration API. Ordinary
discussion tool policy is unchanged.

Validation:

- `NODE_OPTIONS=--max-old-space-size=4096 bun run check` passed on the final code:
  TypeScript, Biome (392 files) and 2,896 tests across 137 files.
- `atelier check`, `atelier check --staged` and staged whitespace checks pass.

- The 48 new service and mounted-app tests cover both memory and fake IndexedDB,
  queued replacement for both decisions, invalidation in the queue and just
  before commit, active-version rechecks, full stage lifetimes, failed writes,
  lost acknowledgements, idempotency, unrelated edits and mixed imported versions.
- Mounted app trials run under Strict Mode, open and decide without a model,
  reopen saved outcomes after a new workspace, check reader controls, preserve
  exact whitespace and repeated-name identities, and exercise focus and Escape.
  Pane trials use 320, 860 and 1600px. Live review registrations refuse Versions
  and world departure before and during flush; held decisions remain guarded
  after closing controls. An empty app has no fixture proposals.
- The existing proposal suite still covers replay, JSON/Git round trips,
  actual IndexedDB Git checkout/reopen, Trash, stale fields and atomic outcomes.

Limits: DOM trials use happy-dom and fake IndexedDB. They do not establish
physical browser layout, touch behavior, live-provider quality, cross-device
sync or deployment behavior. The complete check still emits existing React
act warnings from generation tests, already tracked by worldcrafter-d93c.
No server, watch, build, live service, delegation, independent review, merge or
push was used. The parent owns independent review and merge.

### Exact reviewer task

Run `atelier review worldcrafter-t0jq` in a fresh review thread. Read mission
worldcrafter-ygt7 section 2, the item diff and docs/rebuild/story-proposals.md.
Independently reproduce queued valid Ada-to-Bea replacement with unchanged ID
and clocks for acceptance and decline on both adapters. Check the displayed
copy, queue-time record comparison, callback validity through the final batch,
matching terminal retries and unrelated edits. Import mixed proposal versions
and ensure valid siblings stay reachable while invalid records remain inert.
Exercise the mounted offline review after reload, repeated-name relationships,
cleared versus absent fields, actual field changes, failed/retried decisions,
Strict Mode, readers and split panes. Hold stage and decisions across close,
world departure and Versions before and after flush. Verify current-version
reopening and stale callbacks. Check keyboard/focus and 320/860px rules, run the
required app check, and issue the independent Atelier verdict. Keep Process,
ordinary discussion policy, servers, builds, live services and shipping out of
this review's changes.

### Round 2

I took over after the first review to fix 1-jku7 and two issues from
Chromium trials. I reproduced all three blocking findings and the flash
of an empty list during a refresh.

A fact that changes only its text now shows its subjects alongside the
edit. Changed relationships appear in Before and After. The review uses
event and count labels, reader and author questions, and each candidate's
answer within its own question. At 320px a trial with two answers sharing
the same ID showed each beside the correct question. The same review named
both events bounding a membership.

A review opened during a cancelled departure or interrupted by a reconnect
now reports how to reopen. Page invalidation retires mounted controls.
A synthetic pagehide event in Chromium left no decision buttons until
reopening. The reopened decision applied once and survived reload.

Awaiting a decision now includes its inventory refresh and guard release.
A held list read on each adapter demonstrated that the caller returned
too early before this fix. The initiating pane focuses the rendered outcome.
Empty worlds keep Story changes hidden during a held read.

### Scratchpad width and decisions in split panes

On an isolated Chromium run at 1,400px, the Scratchpad put Story changes
in its 80px margin. The review needed 133px even with text wrapping. It now
shares the heading's writing column. Measured widths matched the editor
at 320, 860, 1,180, 1,400 and 1,800px, including both panes when split.
At 1,400px the review had 620px in one pane and about 505px when split.

Accepting in one pane left the other saying nothing had been applied, even
though storage correctly refused a conflicting decline. Both panes now show
the saved outcome and retire the controls when they reviewed the same copy
in the same workspace and version. Competing decisions still run through
the writer queue. Tests cover both orderings, closing and reopening, and
an unrelated replacement with the same ID and timestamps.

Nine further Chromium trials imported synthetic backups through the app
at 320, 860 and 1,400px. Keyboard opening focused the heading, Escape
returned to the opener, and reload showed the saved outcome without
decision buttons. All seven controls measured at least 44px high with
touch enabled. An unsupported proposal stayed unavailable beside a valid
set. With two people called Keeper, the second joined the guild and the
first person's notes were cleared. A separate decline applied no edits.
The fixtures were prepared with the app's starter folders. In an earlier
fixture without those folders, initial setup changed the implied filing
destination, and acceptance correctly refused the changed effects.

These were isolated Chromium trials with local fixtures, simulated
responses and service workers disabled. They did not test a real phone,
a deployed service worker, live models or live sync.

The second submission passed `bun run check` with TypeScript, Biome
and 2,919 tests in 137 files. All 71 focused review tests passed.
The replacement, mixed-version and offline round-trip trials also passed
on memory and fake IndexedDB. The existing React act warnings remain.

### Responses

- 1-jku7.1: fixed in ab58c6ae7fa14879c6f094697bf6ad2ee6a5e5eb
- 1-jku7.2: fixed in ab58c6ae7fa14879c6f094697bf6ad2ee6a5e5eb
- 1-jku7.3: fixed in ab58c6ae7fa14879c6f094697bf6ad2ee6a5e5eb
