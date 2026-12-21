---
schema: atelier.review
schema_version: 3
round: 1
commit: 791af39734e802466cd2a2101624c789174b396a
reviewers:
- thread:delegated-task:command%3Amcp%3Aad337868-1751-4b86-8282-300e2404479d%3Adelegate-task%3Ad01a8e85-8807-444e-aa4a-83f9c236539d
model: null
verdict: approve
created_at: 2026-12-21T05:16:36.998Z
---

## Size

- **Complexity:** medium — adds one shared guard module (`work-guards.ts`), a small `reviewWork` session contract for `worldcrafter-t0jq`, and an optional eligibility callback in `Repository.checkpoint` across 9 production files.
- **Value:** high — closes real data-loss and race gaps across version switches, world departure, automatic checkpoints, and the upcoming review service (`worldcrafter-t0jq`).
- **Risk of merging it:** low — failures surface clearly in UI and tests, checkout tickets and history formats are untouched, and manual checkpoint semantics remain unchanged.

The value is clearly worth the complexity and risk; every Done when line fits the Goal and Scope without excess.

## Summary

Reviewed the full diff `master...791af39734e802466cd2a2101624c789174b396a` alongside surrounding code in `app/src/app/` (`work-guards.ts`, `pending-edits.ts`, `services.ts`, `history-control.tsx`, `history-dialog.tsx`, `history-session.ts`, `generation.ts`, `manuscript.ts`, `scene-creation.ts`, `bible.ts`, `talk.ts`, `trash.ts`, `page-field.ts`, `articles.ts`, `folders.ts`, `world-home.ts`, `manuscript-pages.ts`, `article-drafts.ts`, `title-drafts.ts`, `app-update.ts`, `hooks.tsx`), `app/src/history/repository.ts`, `app/src/history/git.ts`, `app/src/agent/proposals.ts`, `DESIGN.md`, `PRODUCT.md`, and `app/src/app/work-guards.app.test.tsx`.

Checked each Done when line against the implementation and tests:

1. **Shared guard across Versions and world departure:** `work-guards.ts` unifies `preventSwitch` and `appUpdate.addGuard` via `preventDeparture`, covering generation (including `openRequest` preview assembly via `assembling > 0` and `generateNext` before streaming via `firing.size > 0`), `talk.running`, Bible edits (`bible.edits.pending()`), `startProse` through `openDocument`, scene creation (`manuscript.creation.get().pending`), Trash removal/restore (`trash.removing` and `trash.restoring`), discussion edits (`talk.hasPendingEdits()`), edited next Talk requests (`nextEdited`), unfinished page fields (preserving field destination labels and noting held saves), title drafts, unsent drafts, and `reviewWork`. Checkout tickets (`history-session.ts`) and Git/revision formats (`history/git.ts`, `storage/revisions.ts`) are unchanged.
2. **Release after completion or explicit discard, readers, and version checks:** Verified in `work-guards.app.test.tsx` across `memory` and `indexeddb` for departure and mounted `Versions` (`HistoryDialog` on IndexedDB revision storage). Refusals preserve edited next requests until explicit discard, then allow checkout or require the existing `"New work was saved"` refresh when saved work changed. Reader worlds render without starting a checkpoint timer.
3. **Review service contract (`services.reviewWork`):** `open.hold()` returns an idempotent, reference-counted release function for attached review controls (blocking Versions and world departure only); `operations.track(ResultAsync)` / `operations.hold()` guards stage/accept/decline across departure, Versions, and automatic checkpoints until settlement on every exit (`Ok`, `Err`, or rejection). Verified against `worldcrafter-t0jq`'s requirements and tested with a real `createProposalService().stage(...)` held before and during flush, overlapping holds, failed operations, and world isolation.
4. **Automatic checkpoint eligibility:** `WriterHistory` checks `!inFlightWork(services)` before reading state, after reading state, and via `loaded.checkpoint(undefined, eligible)`. `Repository.checkpoint` rechecks `eligible()` before and after `flushAll`, after `store.state()`, after `storage.dump()`, after `revision` + `documentTree`, and immediately before both `store.publish` paths, aborting cleanly via `RevisionConflict` (`concurrent`) without clearing or duplicating the single 60 s interval. Manual callers pass no `eligible` callback and keep their flush behavior. Idle saved proposals in storage never register with `reviewWork` and permit both departure and automatic checkpoints.
5. **Verification run:** Independently ran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/` (`tsc --noEmit`, `biome check` across 386 files, `2844 pass, 0 fail` across 135 files), targeted `bun test src/app/work-guards.app.test.tsx src/app/scene-prose.test.ts src/app/world-home.app.test.tsx` (`144 pass, 0 fail`), `atelier check`, and `git diff --check master...791af39734e802466cd2a2101624c789174b396a`.

Limits: tests use happy-dom, `fake-indexeddb`, and stubbed LLM responses; physical browser behavior and live `worldcrafter-t0jq` review integration were not exercised here.

## Finding 1: Useful: stopping generateNext during assembly clears firing before prepare settles

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in dedddf8 and verified in 2-r8i5. Stop frees the send slot for retry while the pending save continues to block switching and automatic checkpoints.

In `app/src/app/generation.ts` (`generateNext`, lines 563–571, and `stop`, lines 687–695), calling `stop(documentId)` while `assemble(...)` is still awaiting storage reads deletes `documentId` from `firing` immediately without waiting for `generator.prepare(...)` to settle. Because `generator.prepare(...)` persists the assembled request via `requests.save(...)`, `generation.isBusy()` drops to `false` while that in-flight assembly can still finish and write to `storage.requests`, allowing an immediate departure or automatic checkpoint to race with it. Unlike `openRequest` (which now tracks `assembling` until `finally`), `generateNext` has this pre-existing gap on cancellation. This change did not introduce or worsen it, and normal uncancelled `generateNext` assembly is already covered by `firing.size > 0`.
