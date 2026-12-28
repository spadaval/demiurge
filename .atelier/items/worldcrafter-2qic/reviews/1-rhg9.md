---
schema: atelier.review
schema_version: 3
round: 1
commit: 79c00eb902ec62ba7a614b3892f0112ef08e704e
reviewers:
- thread:delegated-task:command%3Amcp%3A75e6d024-0136-4707-b271-b0dc794743fa%3Adelegate-task%3A80d3bc2a-0f1e-4c15-8ae4-1b43ada838cb
model: null
verdict: approve
created_at: 2026-12-28T18:53:47.926Z
---

## Summary

I audited the verification report in `.atelier/items/worldcrafter-2qic/item.md` against `/home/supadava/whvh-verify/logs/` and `/home/supadava/whvh-verify/summary.tsv`, read the full diff (`master...79c00eb902ec`) and surrounding code in `beats.tsx`, `simulation.tsx`, `rule-checks.ts`, `rules-page.tsx`, `rule-types.ts`, `work-guards.ts`, and the trial scripts, inspected the Fold and 4K screenshots in `/home/supadava/whvh-verify/shots-after/` and `/home/supadava/whvh-verify/pics-after/`, and independently ran the build, linter, targeted unit tests, prompt-size measurement, and six headless Chrome trials (`check:beats`, `check:rules`, `check:simulation`, `check:script`, `check:regenerate`, `check:first-prose`).

- **Report accuracy:** Every pass/fail claim, test count, chunk size, timing figure, and negative-test run matches its log. Two minor nuances: `eval-coauthor.ts --measure-only` reports `15,951` combined characters (`15,960` including the serialized tools array brackets, still well under the `16,500` limit), and `check:regenerate` and `check:first-prose` were marked "not rerun" even though `beats.tsx` is mounted on the scene page (I reran both on the final build and both passed). Seed `986` is confirmed pre-existing on `d2b622d0` with the same 10-step reproduction (`worldcrafter-dgc0`).
- **Five fixes and `simulation-trial.ts`:** All five fixes are clean, focused, and verified by tests and screenshots. The remaining sucrase limitation on inner arrow functions (line 23 for line 29) is honestly disclosed in the report and acceptable given the 202 kB worker budget. Waiting for `beforeunload` to stop cancelling before `location.reload()` in `simulation-trial.ts` fixes a real headless-Chrome dialog hang while an Undo refresh finishes (~100 ms under CPU throttling) without hiding an app data-loss bug.
- **Not checked:** Full `bun run check` (7,134 tests), full 555-shot `shots` run, `check:sync`, `sync-builds-trial.ts`, `combine-trial.ts` sweeps, `check:arrows`, `check:undo`, `check:co-author`, `check:history`, `check:versions`, `check:story-trees`, `check:settings`, real phone hardware, non-Chrome browsers, live sync, or paid models.

### Size

- **Complexity:** medium. Five small UI and parser fixes plus a trial harness fix spread across four areas, including touch pointer-vs-scroll disambiguation in `beats.tsx`.
- **Value:** high. Completes the assembled verification for `worldcrafter-whvh` and removes five real friction points found by a first-time user on 4K and Fold.
- **Risk of merging it:** low. Fixes are scoped to UI interaction, in-memory rule display, and regex error reporting, with no storage, schema, or sync changes, and all relevant browser trials pass.

The value outweighs the cost and risk; nothing needs to be shrunk.

## Finding 1: Useful: Unmounting a beat grip during a touch hold or drag leaves drag state stuck

Recommendation: defer

In `app/src/app/beats.tsx` (`holdStill` and `startDrag`, lines 808-934), if a single beat's grip button unmounts while a finger is resting on it during the 250 ms hold or mid-drag (for example, a remote sync or co-author removes that beat), `holdStill`'s ref cleanup removes the `touchmove` listener but does not call `dragging.current?.()`. When the 250 ms timer fires on the detached button, `grip.setPointerCapture(pointerId)` can throw after `holding.current = true` is already set, leaving `dragging.current` non-null and `holding.current` stuck `true` (blocking subsequent drags and touch scrolling on other grips) until `Escape` is pressed or `Beats` unmounts. No prose is lost or misplaced, and triggering it requires deleting the exact beat being touched within the active gesture window, so this does not block merge; guarding `take()` with `if (!grip.isConnected) return stop()` and cancelling an active drag for that grip on unmount would close the gap cleanly later.
