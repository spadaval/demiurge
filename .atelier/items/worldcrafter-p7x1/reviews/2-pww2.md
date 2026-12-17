---
schema: atelier.review
schema_version: 3
round: 2
commit: 8b902445ff0ab3b8efaf21638eca09bb00143607
reviewers:
- thread:delegated-task:command%3Amcp%3Ad92313cb-42a3-46a0-888d-3bc7b74ac1dc%3Adelegate-task%3A2a801787-f544-4178-a01a-7952a6367774
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-17T01:59:31.885Z
---

## Summary

Reviewed `master...8b902445ff0ab3b8efaf21638eca09bb00143607`, including the worker installation, activation, asset lookup and cleanup protocol, build stamps, update lifecycle, notice, persistence integration and local draft guards. Checked the round-1 fix against the added beat, request, alternative and citation component regressions. Those regressions pass, and the original finding is fixed.

`bun run check` passed type checking, Biome and all 2,152 tests. A separate temporary component integration test reproduced a reload during a pending inspector save, described below. The test was removed from the checkout after review; a copy is at `/tmp/p7x1-review-repro.test.tsx`, with its output at `/tmp/p7x1-review-repro.log`. To repeat it, copy the test into `app/src/app/` and run `bun test src/app/p7x1-review-repro.test.tsx -t 'review:'` from `app/`, then remove the copy. I did not repeat the reported Chrome integration test or production build.

## Finding 1: Critical: Reload this tab discards unfinished beat and request drafts
Recommendation: fix now
Was: 1-7n7g.1
Response: fixed in c017ba3a7afe220ec89cc604aab1a600933e15e7
Now: fixed

The shared reload-guard context now reaches the independent editors. Beat fields and model request drafts register their edits; alternatives inspect their live editor tree, and citations compare their draft with the opened value. The component regressions cover blocking reload and releasing the guard after save or cancellation.

## Finding 2: Critical: Reload abandons direct record edits that are still saving

Recommendation: fix now

The third Done when line requires the update action to respect pending work and flush saves before reloading. The persistence connection in `app/src/app/services.ts:100-103` only waits for `workspace.flushAll()`. Direct inspector commands run through `BibleEditsProvider.edit` in `app/src/app/bible-edit.tsx:94-99`; their pending operation is neither tracked by workspace persistence nor registered with the update guards. A one-click `EditAction` has no text draft to trigger the new form guards.

I reproduced this using the submitted app-update component harness and the lighthouse fixture:

1. Open `/world?at=questions` with an available update. Delay `storyRecords.list()` with a controlled promise after startup, to hold the inspector command before it writes.
2. Click **Choose “He wanted adventure.”**. The Choose button is disabled because the edit is pending. `workspace.hasUnsavedChanges()` is false, and the stored answer to `why-leave` remains `debt`.
3. Call the same `appUpdate.reload()` action used by **Reload this tab**. It returns `true` and invokes the reload callback once while the record command is still blocked. The test expected `false` and zero reloads and failed on that assertion.

A real navigation at that point abandons the JavaScript that would apply the command, so the chosen answer is lost. This affects other direct inspector actions using the same shared edit path. Track the pending command through its actual lifetime at the mutation owner, and make reload wait or block until it settles. Protect operations that outlive their originating component as well. Add a delayed-save regression that verifies reload cannot occur before the record edit finishes and becomes possible after successful completion.
