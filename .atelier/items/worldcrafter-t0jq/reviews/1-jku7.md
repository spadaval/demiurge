---
schema: atelier.review
schema_version: 3
round: 1
commit: 073111fa8c9fe6ef5acfc7b42c4b1fc3acab8ddd
reviewers:
- thread:delegated-task:command%3Amcp%3Adb11e3b9-bd83-4f03-bf8e-062cea705b56%3Adelegate-task%3Ae0efb29e-b598-4c4c-8c0e-20cc0efab5a6
model: null
verdict: changes
created_at: 2026-12-21T05:53:45.746Z
---

## Summary

Reviewed commit `073111fa8c9fe6ef5acfc7b42c4b1fc3acab8ddd` against `master`, mission `worldcrafter-ygt7` (`mission.md` and `decisions.md` section 2), `docs/rebuild/story-proposals.md`, `PRODUCT.md`, and `DESIGN.md`.

### What was checked and how

- **Static inspection:** Read the full diff across all 16 changed files, including `app/src/agent/proposals.ts`, `app/src/story/store.ts`, `app/src/app/story-reviews.ts`, `app/src/app/story-review.tsx`, `app/src/app/story-review.css`, `app/src/app/story-review-fixtures.ts`, `app/src/app/services.ts`, `app/src/app/hooks.tsx`, `app/src/app/world-home-page.tsx`, `app/src/app/scratchpad.tsx`, both new test suites, and doc updates. Confirmed Process (`worldcrafter-cpz8`) and ordinary discussion tool policy were not changed and `story-review-fixtures.ts` is imported only by tests.
- **Full app verification:** Ran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/` — `tsc --noEmit`, `biome check` (392 files), and `bun test` (2,896 tests across 137 files) all passed with 0 failures.
- **Independent reproductions:** Exercised standalone Bun probes directly against both memory and fake-IndexedDB adapters:
  - Verified queued valid Ada-to-Bea replacement with identical proposal ID, `createdAt`, and `updatedAt` refuses both `accept` and `decline`, even if a caller mutates the public `state.get().proposal` object beforehand, and refuses retry when a stored record is replaced with already-applied Bea after a lost acknowledgement.
  - Verified lost-acknowledgement retries for both `accept` and `decline` stay idempotent without extra storage writes while opposite decisions are refused, and unrelated writer edits survive acceptance.
  - Verified mixed JSON world imports (valid v1 alongside v2 unknown version, tampered `review`, extra field, and non-empty `documents`) keep valid siblings listed and operable while invalid entries remain inert diagnostics refused by `createProposalDecisions`.
  - Verified IndexedDB Git checkout (`Repository.checkout`) invalidates stale handles from the old version via the in-queue `version` recheck and fresh capabilities reopen from the new version's current records.
  - Verified rendered markup and state messages across all 6 proposal states (`pending`, `collecting`, `failed`, `cancelled`, `applied`, `declined`) and across supported commands (`addEvent`, `addMembership` with `since`/`until`, `addFact`, `updateFact` text-only, `openQuestion` and `candidate` refs), which exposed Finding 1.
  - Verified `createStoryReviews` lifecycle during `appUpdate.leave()` flush, mid-flight `active()` flip, and immediate post-`await` guard status, which exposed Findings 2 and 3.
- **Limits:** DOM and layout checks rely on happy-dom, fake IndexedDB, static CSS review (`@media (max-width: 860px), (pointer: coarse)` and `@container pane (max-width: 380px)`), and server-rendered markup; physical browser rendering, touch targets, live model servers, builds, and cross-device sync were not tested.

### Size

- **Complexity:** high — adds a reusable review UI and service capability layer and extends `createProposalDecisions` and `transactStory` with content-binding and pre-commit validity contracts that Process (`worldcrafter-cpz8`) and departure guards must keep.
- **Value:** high — delivers the core review surface, offline decisions, and departure/version safety wiring required by the mission outcome and blocking `worldcrafter-cpz8`.
- **Risk of merging it:** medium — reaches writers on World home and Scratchpad and coordinates story commits with departure/version guards; the core transaction, content-comparison, and guard wiring are sound, but the lifecycle and presentation bugs below can wedge controls or hide reviewed relationships.

## Finding 1: Important: Review presentation omits fact relationships on text-only updates and displays raw IDs for events, questions, and candidate refs

Recommendation: fix now

In normal use of the supported review vocabulary (`PROPOSAL_MUTATIONS` includes `addEvent`, `describeEvent`, `addMembership`, `updateMembership`, `addFact`, and `updateFact`), `StoryReviewContents` omits relationships or drops readable names:

1. **Missing `about` relationships on `updateFact`:** At `app/src/app/story-review.tsx:145-148`, `related` only collects string fields listed in `referenceKinds`. Because `Fact.about` is an array of `Ref` objects, an `updateFact` that changes only `text` shows neither `review-related` nor `about` in `review-fields`. Independently reproduced with an existing fact about `actor/keeper/2`, `openQuestion/q1`, and `candidate/q1/c1`: the rendered `Update fact` item displays only `Record: fact/f1` and the `Text` before/after, hiding all records the fact is about.
2. **Events and questions render raw IDs instead of readable labels:** At `app/src/app/story-review.tsx:39-49`, `recordName()` checks `name`, `title`, `text`, `want`, and `id`, omitting `label` (used by `event` and `count`) and `question` (used by `openQuestion` and `readerQuestion`), even though `proposal-plan.ts:310` guards all six naming fields. Independently reproduced with `addEvent({ id: "ev-new", label: "Coronation Dawn", ... })`, `addMembership({ ..., since: "ev-existing", until: "ev-new" })`, and `addFact({ ..., about: ["event:ev-existing", "open-question:q1"] })`: the review renders `Create event: ev-new`, `ev-existing (event: ev-existing)`, `ev-new (event: ev-new)`, and `q1 (openQuestion: q1)` instead of `Coronation Dawn`, `Harbor Fire`, and `Who lit the beacon?`.
3. **Existing candidate references resolve to `Untitled`:** At `app/src/app/story-review.tsx:50-67,103-104`, `Reference` looks up `${kind}/${encodeURIComponent(id)}` in `records`. Candidate answers live inside `openQuestion/<questionId>` rather than as top-level `candidate/<id>` records, so an existing fact referencing `{ kind: "candidate", questionId, id }` renders `Untitled (candidate: <id>)` without the answer text or question identity.

Fix `recordName()` to include `label` and `question`, render `candidate` refs by resolving them from their owning `openQuestion` record (including `questionId`), include `about` refs in `review-related` for facts (at least when `about` is unchanged or always alongside `referenceKinds`), and add regression coverage for event labels, question refs, and text-only `updateFact`.

## Finding 2: Important: Opening during departure flush or invalidation mid-decision wedges review state and drops clicks

Recommendation: fix now

`createStoryReviews` (`app/src/app/story-reviews.ts`) conflates temporary `active() === false` / invalidation with explicit `close()` when updating `state`, leaving still-mounted controls wedged or unresponsive:

1. **Opening a review during `appUpdate.leave` flush wedges permanently on `"Reading saved review…"`:** `services.ts:151-153` defines `active()` as `!appUpdate.state.get().reloading && workspace.connection.status.get().kind === "open"`. When `appUpdate.leave()` flushes (`app/src/app/app-update.ts:343`), `reloading` is `true` during `persistence.flush()`. If a review opens during that flush (the exact `"during"` timing exercised in `app/src/app/story-review.app.test.tsx:488`), `open()` holds `work.open`, causing `leave()` to abort departure and reset `reloading` to `false`. Meanwhile `ready` (`app/src/app/story-reviews.ts:83-86`) finishes while `reloading` is still `true`, hits `if (!valid()) return;`, and exits without updating `state`. Independently reproduced: after `leave()` returns `false`, `handle.state.get()` stays `{ proposal: null, busy: "opening", message: null, failed: false }` forever while still holding `work.open`. (`story-review.app.test.tsx:507` awaited `handle.ready` and immediately closed without asserting that the opened review loaded or failed cleanly.)
2. **A decision refused because `valid()` flipped false mid-flight leaves `busy` stuck at `"accept"` / `"decline"`:** At `app/src/app/story-reviews.ts:137`, `state.set(...)` is guarded by `if (valid())`. If `active()` becomes `false` while a decision is queued or preparing (for example, a transient storage reconnect or departure flush) or `invalidate()` fires while `ReviewControls` stays mounted (e.g., bfcache `pagehide` followed by `pageshow`), `operation` cleanly returns an error, `state.set` is skipped, and `handle.state.get()` stays `{ ..., busy: "accept", message: null, failed: false }` permanently (independently reproduced), leaving buttons permanently disabled on `"Applying…"` with no alert.
3. **Clicking Accept/Decline when `valid()` is already false is a silent no-op in the UI:** At `app/src/app/story-reviews.ts:119-123`, `decide()` returns `errAsync(...)` without updating `state`, and `ReviewControls.decide` (`app/src/app/story-review.tsx:337-345`) discards the return value, so a mounted panel whose capability was invalidated gives no visible error or focus feedback on click.

When `!closed`, ensure `open()` never leaves `busy: "opening"` stuck on exit (either do not treat a transient `reloading` flush as silent abandonment, or settle to a clear failed/reopen state), ensure `decide()` always clears `busy` and sets the refusal alert message when `!closed` (both on early `!valid()` rejection and on settled errors), and add regression tests asserting usable state and alert messaging in these cases.

## Finding 3: Important: Decision promises resolve before releasing the operation guard or refreshing inventory

Recommendation: fix now

Unlike `stage()` (`app/src/app/story-reviews.ts:182-207`), which wraps the underlying operation, `await refresh()`, and `finally { release(); }` in its returned `ResultAsync`, `decide()` (`app/src/app/story-reviews.ts:125-161`) attaches an unreturned `.then(...)` for `state.set`, `await refresh()`, and `releaseOperation()` and returns the inner `operation` directly.

Independently reproduced: immediately after `const res = await handle.accept()` resolves with `Ok`, `work.operations.pending()` is still `true` until the detached `.then()` completes `refresh()` and runs `finally { releaseOperation(); }`. This breaks the caller-visible lifetime contract for `worldcrafter-cpz8` and tests (notice `story-reviews.test.ts:133` and `story-review.app.test.tsx:355` had to await a refresh or poll `work.operations.pending()` after settlement), and makes `ReviewControls.decide` (`app/src/app/story-review.tsx:337-345`) rely on a microtask ordering coincidence between the detached `.then(() => state.set(...))`, React's async commit of `<p ref={outcome}>`, and `outcome.current?.focus()`.

Wrap `decide()`'s full settlement (`state.set`, `await refresh()`, and `finally { releaseOperation(); }`) inside the returned `ResultAsync` just like `stage()`, and move outcome focusing in `ReviewControls` to an effect after the outcome element commits (or ensure focus runs after React commits the updated state).

## Finding 4: Useful: Empty worlds flash the Story changes loading section on every bible refresh

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in ab58c6a and verified in 2-rein. Empty worlds keep Story changes hidden while reading the saved list.

In `app/src/app/story-review.tsx:438-466`, `SavedStoryReviews` calls `reviews.refresh()` whenever `bible.state` changes, setting `inventory.loading = true`, and renders `<section class="saved-reviews"><h2>Story changes</h2><output>Reading saved proposals…</output><button>Refresh reviews</button></section>` whenever `inventory.loading` is true. On worlds with no saved proposals (including before Process ships), every story edit on World home or Scratchpad briefly mounts and unmounts the entire Story changes section. Keeping the section hidden while `loading` if there are no proposals, invalid entries, problems, or open review avoids layout shift on empty worlds.
