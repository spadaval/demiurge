---
schema: atelier.review
schema_version: 3
round: 2
commit: f636db8bc5a4d2385a09ab713ac78bb665d84142
reviewers:
- thread:delegated-task:command%3Amcp%3A3e530b3e-8668-4109-9521-41f51e1afca7%3Adelegate-task%3A0cb01b37-254a-4061-9dac-e2410febd7c2
model: null
verdict: approve
created_at: 2026-12-21T15:22:19.886Z
---

## Summary

Reviewed round 2 of `worldcrafter-gs2x` (`master...f636db8bc5a4d2385a09ab713ac78bb665d84142`, round 2 fix `c18031757740eb650af003562e1aeea87739e54e`) against the Goal, all Ready for review lines, review `1-mbhd`, mission `worldcrafter-b62u` and its `decisions.md`, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/document-work.md`.

**Checked:**
- **Code & contracts:** Inspected the full production diff across `app/src/app/bookkeeping-work.ts`, `app/src/app/bookkeeping.tsx`, `app/src/app/document-tools.tsx`, `app/src/app/document-work.ts`, `app/src/app/hooks.tsx`, and `app/src/app/trash.ts`, plus their integration with `passages-controller.ts`, `article-drafts.ts`, `work-guards.ts`, `world-home-page.tsx`, `story/store.ts` (`transactStory`), and `agent/bookkeeping-approval.ts`. Verified `app/src/agent/` is completely untouched (`worldcrafter-kd6e` receipt, reconnect, guard, and tool-vocabulary guarantees preserved), no durable review sessions or background tasks were added, and `worldcrafter-61he` / `1-mbhd.3` backlog settlement remains for the lead.
- **Carried findings & implemented deferred item:**
  - `1-mbhd.1`: Fixed. `Bookkeeping` now subscribes directly to `getPassagesController(session).state` (no flattened branch prop from `DocumentTools`). `bookkeepingBranches` returns `null` whenever `status !== "ready"` or `unreadable?.branches !== undefined`. Loading, failed, and unreadable branch states disable `Review`, `Re-review`, and `Apply`, display actionable guidance without falsely claiming changed prose, refuse direct `collectBookkeeping` and `applyBookkeeping` calls (including inside `valid()` at preparation and reconnect retry boundaries) with zero writes or receipts, cancel offscreen auto runs on passage changes, recover unchanged reviews once ready, and keep changed equal-text alternatives stale.
  - `1-mbhd.2`: Fixed. `applyBookkeeping` and `dismissBookkeeping` require exact object membership in `review.suggestions` and `actionable` (`"pending" | "error"`) state before mutating state or holding an operation. Same-tick `Dismiss` followed by `Apply`, terminal `"applied"`/`"dismissed"` actions, and stale clicks (`Apply`, `Dismiss`, `Clear review`) immediately after a superseding review with the same suggestion ID publishes are all ignored while genuine save errors retain receipt-aware retry.
  - `1-mbhd.3` (deferred in round 1, implemented here): Verified. `activeDocumentOperation` in `app/src/app/trash.ts` now includes `pendingArticleDocument(articleDrafts.links.get(), article)` synchronously before `loadStory` on both writer (`trash.remove`) and direct-command (`trash.prepare`) paths, refusing affected Trash during held operations while allowing unrelated owners.
- **Automated suites:**
  - Focused: `bookkeeping.test.tsx`, `bookkeeping-approval.test.ts`, `writing-work.test.tsx`, `trash.app.test.tsx`, `story/trash.test.ts` — 321 pass, 0 fail (2,355 assertions).
  - Full `bun run check` in `app/` (`TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY`, `NODE_OPTIONS=--max-old-space-size=4096`): `tsc --noEmit`, `biome check` (418 files), and `bun test` — 3,783 pass, 0 fail (238,388 assertions across 150 files).
  - `atelier check` and `git diff --check master...f636db8bc5a4d2385a09ab713ac78bb665d84142`: clean.
- **Lead's Chromium evidence for this revision (`/tmp/b62u-trials/retain2-*.log` across 320, 860, and 1400 px for scenes and articles):**
  - `retain2-bk-recheck.log`: 88/88 passed (`away`, `auto`, `paired`, `restored`, `busy`, `queued`, `transfer`).
  - `retain2-bk-safety.log`: 18/18 passed (`race` 6/6, `branches` 6/6, `same` 6/6).
  - `retain2-bk-firstlink.log`: 3/3 passed (immediate Trash refusal during held operation on pending first article link).
  - `retain2-bk-unreadable.log`: 12/12 passed (error and malformed branch annotations fail closed).
  - `retain2-bk-recovered.log`: 12/12 passed (unchanged reviews recover after resolving failed/malformed annotations).
- **Not checked:** Live model providers, physical phones, Safari, deployed Cloudflare Worker, and cross-device sync.

No new findings. Ready to merge.

## Finding 1: Critical: Replacement sessions authorize stale Bookkeeping approvals while passage annotations are loading or unreadable
Recommendation: fix now
Was: 1-mbhd.1
Response: fixed in c18031757740eb650af003562e1aeea87739e54e
Now: fixed

Verified in `bookkeeping-work.ts`, `bookkeeping.tsx`, and `document-tools.tsx`, covered by 22 new Bun regression tests (replacement sessions across memory/IndexedDB × scene/article × same/changed/failed/unreadable plus 6 preparation/reconnect boundary cases), and confirmed in Chromium (`retain2-bk-branches.log` 6/6, `retain2-bk-same.log` 6/6, `retain2-bk-unreadable.log` 12/12, `retain2-bk-recovered.log` 12/12).

## Finding 2: Critical: Apply overwrites a dismissed or already-applied suggestion state and commits dismissed changes
Recommendation: fix now
Was: 1-mbhd.2
Response: fixed in c18031757740eb650af003562e1aeea87739e54e
Now: fixed

Verified in `bookkeeping-work.ts` (`applyBookkeeping`, `dismissBookkeeping`, `setState`) and `bookkeeping.tsx` (`clearReview`), covered by 20 new Bun regression tests (same-tick `Dismiss`→`Apply`, terminal `applied` actions after page invalidation, and stale `Dismiss`/`Apply`/`Clear review` clicks across superseding reviews with identical suggestion IDs), and confirmed in Chromium (`retain2-bk-race.log` 6/6).
