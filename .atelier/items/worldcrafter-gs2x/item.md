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

Round 1 feedback: both critical findings in review 1-mbhd hold. Loading passage
annotations were mistaken for an empty branch list, and Apply replaced dismissed
or applied state before validating it. The same identity gap let an old rendered
Dismiss affect a superseding suggestion with the same ID. The first-link deferred
finding also holds: a pending article link was absent from the synchronous Trash
check. All four state boundaries are fixed here; the lead still owns backlog
settlement.

Bookkeeping now subscribes to authoritative passage state itself, rather than
receiving a branch list flattened by the toolbar. Loading, failed and unreadable
branch annotations disable Review, Re-review and Apply. Collection requires
readable branches before capturing its source and again in the held session.
Apply checks readiness in the existing synchronous write guard, including guarded
reconnect retries. Loading explains the wait instead of claiming changed prose;
failed or unreadable branches explain reopening or resolving Outline & versions.
An unchanged review becomes usable when the same alternatives are ready. A changed
alternative remains stale. Automatic collection also watches passage changes
offscreen, without changing consent, cooldown or the allowance.

Apply and Dismiss require the exact current suggestion and pending or error state.
Dismissed and applied states cannot be overwritten by old actions. Old rendered
Apply, Dismiss and Clear review buttons cannot act on a superseding review with
the same ID. Late Apply state updates also stay with their original review.
Legitimate save errors retain receipt-aware retry. The Trash check includes a
matching document in articleDrafts.links before its owner link reaches the bible,
on both writer and direct-command paths. Unrelated owners remain removable.

Validation: all 99 Bookkeeping cases pass, comprising the original 21, the 32
round 1 recovery cases and 46 new revision regressions. The additions cover memory
and fake IndexedDB scene/article replacement sessions with held annotation reads,
unchanged and equal-text changed alternatives, failed and unreadable branches,
direct collection and Apply refusal with no receipt or extra model call, recovery
of unchanged reviews, same-tick Dismiss/Apply, terminal applied state, old rendered
buttons during superseding publication, pending first article links on both Trash
paths and unrelated owners. Six cases change passage state after asynchronous
write preparation or during reconnect, then retry the same approval after ready.
The existing typed approval implementation and tool vocabularies are unchanged.

The final `bun run check` in app passed TypeScript, Biome (418 files) and all
3,783 tests across 150 files, with 238,388 assertions and zero failures, using
`export TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY` and
`NODE_OPTIONS=--max-old-space-size=4096`. `atelier check`, its staged descriptor
check and `git diff --cached --check` pass. Existing React act warnings remain
in the full suite. All Ready for review lines were rechecked, and the staged
code, tests, documentation and this Report were inspected for scope.

The supplied disposable Bun probes were run unchanged: 16 passed and four
IndexedDB first-link cases timed out because they click Review before passage
annotations become ready. Review is now correctly disabled then. The permanent
first-link cases explicitly await initial annotation readiness and all four pass,
including both storage adapters and both Trash entry points. The probes and all
retain1 evidence remain unchanged. No Chromium repro script was run or edited.

Limits: automated tests use simulated responses, memory storage and fake IndexedDB.
The lead owns browser integration at 320, 860 and 1400 pixels and independent round
2 review. Live providers, phones, Safari, deployed workers and cross-device sync
remain unverified. No bypass, delegation, independent review, merge, push, build,
server, watch, deployment or external service was initiated. The lead owns
deferred/backlog settlement, including worldcrafter-61he and review 1-mbhd.3.

Exact next reviewer task: Run `atelier review worldcrafter-gs2x` in a fresh
independent reviewer thread for round 2. Read every Ready for review line, review
1-mbhd, mission worldcrafter-b62u and its decisions.md, PRODUCT.md, DESIGN.md and
`docs/rebuild/document-work.md`. Recheck findings 1-mbhd.1 and 1-mbhd.2 and the
implemented first-link finding 1-mbhd.3. Require readable authoritative passage
state for collection and Apply, including guarded write/reconnect rechecks.
Hold replacement-session annotation reads after an equal-text alternative switch;
try loading, failed and unreadable branches and direct calls as well as UI buttons.
Require zero stale receipts or writes, actionable feedback without a false prose
edit claim, and recovery of an unchanged review after readiness. Exercise same-tick
Dismiss then old Apply, Apply/Dismiss against terminal states and clicks from old
rendered rows immediately when a new review with the same summary ID publishes.
Require the new review to remain pending and genuine error retries to work.
Simulate an article's first link pending in articleDrafts.links; require immediate
affected Trash refusal on writer and direct-command paths while Apply holds the
writer queue, and allow unrelated owners. Preserve all round 1 recovery behavior:
collapse, tabs, last-tab closure, replacement editors, split panes, Home routing,
Stop, once-only Apply, offscreen departure/checkout/unload/checkpoint guards,
idle Trash withholding, rollback, restoration, stale callbacks, independent discard,
guard release, Auto opt-in/cooldown/cap, and worldcrafter-61he's page-restoration
explanation. Preserve worldcrafter-kd6e's receipt, reconnect, source/field/identity
guarantees and tool vocabularies. Run focused suites and the full app check with
`export TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY` and
`NODE_OPTIONS=--max-old-space-size=4096 bun run check`. Inspect the lead's Chromium
evidence for this revision, then record findings and verdict through Atelier.
Leave integration, deferred/backlog settlement and merge to the lead.

### Responses

- 1-mbhd.1: fixed in c18031757740eb650af003562e1aeea87739e54e
- 1-mbhd.2: fixed in c18031757740eb650af003562e1aeea87739e54e
