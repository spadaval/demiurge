---
schema: atelier.review
schema_version: 3
round: 1
commit: ff53f17d2c48e830dfe52e0b0e0d650360b31be9
reviewers:
- thread:delegated-task:command%3Amcp%3A098a6f77-9cba-428f-a267-f906a953b5d8%3Adelegate-task%3A5a2d6055-ccf7-4686-bd89-20aa0ba9ff81
model: null
verdict: changes
created_at: 2026-12-21T15:03:01.457Z
---

## Summary

Reviewed `master...ff53f17d2c48e830dfe52e0b0e0d650360b31be9` against the item Goal, every Ready for review line, mission `worldcrafter-b62u` and its `decisions.md`, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/document-work.md`.

**Checked:**
- Code and contracts: `app/src/app/bookkeeping-work.ts`, `app/src/app/bookkeeping.tsx`, `app/src/app/document-work.ts`, `app/src/app/hooks.tsx`, `app/src/app/trash.ts`, and their integration with `document-tools.tsx`, `world-home-page.tsx`, `work-guards.ts`, `passages-controller.ts`, `writing-work.ts`, `bible.ts`, `story/store.ts`, `agent/bookkeeping-approval.ts`, and `agent/bookkeeping.ts`. Confirmed `app/src/agent/` is unchanged (`worldcrafter-kd6e` receipt, reconnect, guard, and tool-vocabulary guarantees preserved), no durable review sessions or background tasks were added, and `worldcrafter-61he` backlog settlement is left to the lead.
- Automated suites:
  - Focused: `bookkeeping.test.tsx`, `bookkeeping-approval.test.ts`, `writing-work.test.tsx` (231 pass, 0 fail); `trash.app.test.tsx`, `story/trash.test.ts` (44 pass, 0 fail).
  - Full `bun run check` in `app/` with `TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY` and `NODE_OPTIONS=--max-old-space-size=4096`: `tsc --noEmit`, `biome check` (418 files), and `bun test` (3,737 pass across 150 files, 237,944 assertions).
  - `atelier check` and `git diff --check`: clean.
- Lead's Chromium evidence for this revision (`/tmp/b62u-trials/retain1-bk-*.log` at 320, 860, and 1400 px for scenes and articles):
  - `retain1-bk-recheck.log`: 88/88 passed across `away` (`collapse`, `tab`, `closed`, `running`, `stop`, `tab-apply`), `auto` (`collapse`, `trip`), `paired` (`review`, `writing`, `trash`), `restored` (`restored`, `reopen-restored`), `busy` (`running`), `queued` (`tab-apply`), and `transfer` (`early`, `late`, `rollback`).
  - `retain1-bk-same.log`: 6/6 passed.
  - `retain1-bk-branches.log`: **0/6 passed** — reproduced stale Apply committing during replacement-session annotation loading (Finding 1).
  - `retain1-bk-dismiss.log` / `retain1-bk-race.log`: **0/6 passed** — reproduced same-tick `Dismiss` followed by `Apply` committing the dismissed suggestion (Finding 2).
- **Not checked:** live model providers, physical phones, Safari, deployed Cloudflare Worker, and cross-device sync.

**Size:**
- **Complexity:** medium — extracts Bookkeeping lifecycle into `bookkeeping-work.ts` on the shared `documentWork` slot, adds a shared page lifetime in `document-work.ts`/`hooks.tsx`, and adds synchronous affected-operation refusal in `trash.ts`.
- **Value:** high — directly fulfills the mission outcome so writers keep in-progress and idle Bookkeeping reviews across tabs, panes, and closed editors without repeated model calls.
- **Risk of merging it:** high — two authorization defects allow a stale or dismissed suggestion to commit to the story bible.

The design and scope fit the outcome well; resolving the two critical authorization findings below makes the change ready to merge.

## Finding 1: Critical: Replacement sessions authorize stale Bookkeeping approvals while passage annotations are loading or unreadable

Recommendation: fix now

This violates the item Goal ("Retain pending suggestions and their original approval checks in the same workspace, even when the last visible editor for that document unmounts"), Ready for review line 1, and mission `worldcrafter-b62u` Decision 2 ("Revalidate the source content, ownership, branches and target on return and before use").

In `app/src/app/bookkeeping-work.ts` (`branches`, lines 99-103) and `app/src/app/document-tools.tsx` (`Review`, lines 92-104), active passage branches are derived from `getPassagesController(session).state.get().branches.map((b) => b.activeVersionId).join("/")` without checking `state.status === "ready"` or `state.unreadable?.branches`.

When a review is collected on a document with no branches (`reviewBranches === ""`, `snapshot.activeKey === ""`), and the writer later adds or switches to an equal-text passage alternative (`originalStale === true`), closing the last tab disposes the session. On reopening, the replacement `DocumentSession` creates a fresh `PassagesController` whose initial state is `{ status: "loading", branches: [] }`. While the annotation read is in flight (and permanently if annotation loading ends in `status: "error"` or with `unreadable.branches`), both `Review`'s `activeKey` prop and `branches(session)` evaluate to `""` — matching the original review's `""`. `<Bookkeeping>` treats the review as fresh and enables **Apply**, and `applyBookkeeping`'s `valid()` passes `live.activeKey !== review.snapshot.activeKey` and `branches(session) !== original.reviewBranches`, allowing `applyBookkeepingApproval` to commit the stale suggestion to the story bible.

The same omission affects `collectBookkeeping` (lines 126, 165): starting a review while `passages.status !== "ready"` stamps `activeKey` and `reviewBranches` as `""` before saved branches load.

**Reproduced in Chromium** across all 6 combinations (320, 860, 1400 px × scene and article) in `/tmp/b62u-trials/retain1-bk-branches.log` (`originalStale: true`, `enabledDuringRead: true`, `beforeRelease: 1`, `final: 1`, `pass: false` in 6/6).

**Fix:**
- Treat any non-ready or unreadable branch state (`state.status !== "ready" || state.unreadable?.branches !== undefined`) as unavailable (`null`), never `""`.
- In `Bookkeeping`, disable `Apply` and `Review` while passage annotations are loading or errored/unreadable (without falsely displaying `"Prose changed"` during loading).
- In `collectBookkeeping` and `applyBookkeeping`, require `getPassagesController(session).state.get()` to be ready with readable branches before capturing `reviewBranches` and synchronously inside `valid()` (failing closed if loading/error/unreadable).
- Add automated regressions (memory and fake IndexedDB, scene and article) that hold replacement-session annotation reads after an equal-text alternative switch and verify `Apply` stays disabled during loading and refuses if invoked directly, as well as refusing on failed/unreadable branch loads.

## Finding 2: Critical: Apply overwrites a dismissed or already-applied suggestion state and commits dismissed changes

Recommendation: fix now

This breaks Ready for review line 1 and the mission's core approval guarantee ("A stale approval cannot replace newer work" / writer intent wins).

In `app/src/app/bookkeeping-work.ts` (`applyBookkeeping`, lines 239-253):
- The entry guard checks only `original.states.get(suggestion.id)?.kind === "applying"`, omitting `"dismissed"` and `"applied"`.
- Line 253 immediately calls `setState({ kind: "applying" })`, clobbering `{ kind: "dismissed" }` (or `{ kind: "applied" }`) before `slot.operate` starts.
- Consequently, the check inside `valid()` at line 268 (`live.states.get(suggestion.id)?.kind === "dismissed"`) is defeated whenever `Dismiss` ran immediately before `Apply` (for example, same-tick or before React unmounts the dismissed row). `applyBookkeepingApproval` commits the dismissed suggestion to the story bible and sets the row to `"applied"`.
- Likewise, invoking `applyBookkeeping` on an already `"applied"` suggestion overwrites `"applied"` with `"applying"`, and if prose or lifetime has since changed it turns an already-applied suggestion into an `"error"` row.

**Reproduced in Chromium** across all 6 combinations (320, 860, 1400 px × scene and article) in `/tmp/b62u-trials/retain1-bk-dismiss.log` and `/tmp/b62u-trials/retain1-bk-race.log` (`events.fired: ["Dismiss", "Apply"]`, `after: 1`, state shows `"Applied"`, `pass: false` in 6/6).

**Fix:**
- Reject any state other than `"pending"` or `"error"` at the top of `applyBookkeeping` before calling `setState({ kind: "applying" })` (and keep `valid()` rejecting `"dismissed"` / `"applied"` as defense in depth).
- Add automated regressions covering same-tick `Dismiss` followed by `Apply` (and `Apply` on an already-applied suggestion) for scenes and articles.

## Finding 3: Useful: Synchronous Trash refusal misses an active operation on a newly saved article whose first link is still only in articleDrafts.links

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in c1803175 and verified by 2-ij9q. Both removal paths check the temporary article link before queuing. Chromium refused the move immediately at 320, 860 and 1,400 px during first-link recovery.

In `app/src/app/trash.ts` (`activeDocumentOperation`, lines 455-466), synchronous request-time refusal before `loadStory` joins the serialized writer queue computes affected documents solely from `removedDocuments(state.story, target)`. If an article's first prose was just saved and its link is still pending in `articleDrafts.links` (not yet reflected in `bible.state`), `removedDocuments(state.story, target)` returns an empty set, so a Trash request made while an `Apply` is held on that article can queue behind `Apply` in `loadStory` instead of refusing synchronously at request time. Including any `documentId` in `articleDrafts.links.get()` matching `target` closes that narrow window.
