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

Bookkeeping Apply now authorizes one immutable reviewed command inside the
story writer queue. A newer summary or unfinished field cannot be overwritten,
and retry cannot create a second fact or discrepancy from the same suggestion.
Independent suggestions retain their own Apply and Dismiss controls.

Implementation:

- [bookkeeping-approval.ts](../../../app/src/agent/bookkeeping-approval.ts)
  freezes each typed command, source fingerprint, owner, field/identity guards,
  effects and application ID. It reuses the planner below tool parsing and
  `transactStory` from `worldcrafter-g7yj` at `4f6357d`.
- Each effect and its exact `bookkeeping-application` receipt commit atomically.
  Reopened attempts and deliberate retries reconcile that receipt before
  considering pending field effects. A matching value without the receipt
  cannot claim authorship. The old pre-queue `prepareSuggestionCommand` path,
  including its collision reminting, is removed; its tests now use guarded
  approval or the pure planner.
- Subject resolution, query answers and suggestions use one active snapshot.
  The captured live source supplies its query prose. Before another model turn,
  removed/recreated snapshot records stop disclosure. Typed guards also compare
  the source, owner, subject and nested endpoints' Trash generations, including
  remove/restore with identical fields and no intermediate view refresh.
- App callbacks recheck the current review, version, branch, source and live
  summary draft at the final write boundary and on reconnect. Operation guards
  last through settlement and Bible refresh. Errors keep visible retry or
  re-review guidance. A saved effect whose visible refresh failed can recover
  without another effect. Notes and unrelated edits survive.
- Generic proposal tool lists, `PROCESS_TOOLS`, saved Process validation,
  ordinary tools and automatic review defaults/bounds remain intact. Typed
  absent-generation checks are explicit so existing Process reviews retain
  their prior semantics. Documentation is in
  [story-proposals.md](../../../docs/rebuild/story-proposals.md), PRODUCT.md
  and DESIGN.md.

Evidence:

- [bookkeeping-approval.test.ts](../../../app/src/agent/bookkeeping-approval.test.ts)
  covers memory and fake-indexeddb, actual IndexedDB close/reopen, all four typed
  commands, queued summaries, absent/no-op fields, fixed-clock recreation,
  affected versus unrelated Trash, nested candidate endpoints, ambiguous
  collisions, failures before commit, lost acknowledgements, a second failure,
  later unrelated writing and deliberate retry. Application IDs and effect IDs
  stay fixed. A receipt also preserves a later summary after an uncertain save.
- [bookkeeping.test.ts](../../../app/src/agent/bookkeeping.test.ts) exercises
  simulated inference with frozen queries and original field baselines, edits
  during inference, and removal/restoration before another send.
  [bookkeeping.test.tsx](../../../app/src/app/bookkeeping.test.tsx) exercises
  the app's Review/Apply path, live typing during reconnect and asynchronous
  write preparation, equal-text alternative switches, closed controls,
  independent suggestions, double Apply and visible two-failure retry for all
  three suggestion kinds. It also verifies saved-effect/view-refresh recovery.
- The focused five-file suite passed 261 tests with zero failures, including
  existing proposal and Trash regressions.
- Negative control: the newer-summary app regression fails against the
  original `4f6357d` Bookkeeping production files. It waits for the refusal the
  old implementation never provides. Both revised files were restored in a
  `finally` block before the final check.
- Lead-provided Chromium evidence at `4f6357d` reported 12 of 45 baseline cases
  passing at 320/860/1400px. Disposable logs were
  `/tmp/b62u-trials/g7yj2-{summary,effects,queue}.log` and `queue.test.ts`.
  This implementation does not claim revised browser results; the lead owns
  rerunning those trials against the submitted commit.

Validation: `bun run check` passed with typecheck, Biome and all 3,407 tests
across 147 files, zero failed. It used
`TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY` and
`NODE_OPTIONS=--max-old-space-size=4096`. The existing React `act(...)` warnings
remain tracked by `worldcrafter-d93c`. `atelier check` and `git diff --check`
passed before staging. `atelier check --staged` and
`git diff --cached --check` also passed. The staged diff contains only the
13 intended implementation, regression, documentation and item-report files.

Limits: local tests use simulated providers, memory and fake-indexeddb. They do
not establish physical-device, real-browser, live-provider, deployed-service or
cross-tab/device behavior. Pending Bookkeeping reviews remain in memory;
retaining them across navigation is separate work. No build, dev server, watch,
deployment, external service, bypass, delegation, independent review, merge or
push was performed. The lead owns browser trials and the fresh review.

Next reviewer task: use Agent Factory, run
`atelier review worldcrafter-kd6e` in a fresh thread, and review round 1.
Independently verify immutable typed plans stay below tool parsing; all three
tool lists and saved Process reviews remain compatible; and a single suggestion
cannot overwrite newer saved/draft writing or create another effect after lost
acknowledgement, a second failure and a later unrelated edit. Check source,
owner, subject, nested endpoints and Trash generations through remove/restore,
the final live field/prose/alternative/lifetime checks on every attempt,
attributable receipts, operation guards, Bible refresh and visible recovery.
The lead should rerun its 45 Chromium cases at all three widths against the
submitted commit, then record any fresh findings before the independent verdict.
