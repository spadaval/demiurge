---
schema: atelier.review
schema_version: 3
round: 2
commit: 916c17377f1f4dabbc8e47c6fcca780ca9b73cb4
reviewers:
- thread:delegated-task:command%3Amcp%3A44c3cf8c-d4a9-4eb0-b4f2-9becd837e98f%3Adelegate-task%3A6ab5ed3d-6132-41f9-acee-b6d05cd50114
model: null
verdict: approve
created_at: 2026-12-28T14:26:39.810Z
---

## Summary

Reviewed round 2 (`82a808fd1466dacc808be08c68c86ea564c1a8c1`) and the full branch diff `master...916c17377f1f4dabbc8e47c6fcca780ca9b73cb4`, focusing on `app/src/time/clashes.ts`, `app/src/time/commands.ts`, `app/src/time/chronology.ts`, `app/src/story/counterfactual.ts`, `app/src/story/counts.ts`, `app/src/story/pacing.ts`, `app/src/agent/co-author-tools.ts`, and `app/scripts/eval-continuity.test.ts`.

### What was checked and how

- **Automated checks and build:** `cd app && bun run check` passed (`tsc --noEmit`, Biome across 881 files, `6924 pass, 1 skip, 0 fail`, including `scripts/eval-continuity.test.ts` at 0.93 s for the dry CLI test using `BUN_INSTALL_CACHE_DIR`). `cd app && bun run build` passed (`built in 1.32s`). `bun scripts/eval-coauthor.ts --measure-only` confirmed 14,907 characters (1,941 system prompt + 12,966 tool definitions), under the 16,500 ceiling.
- **`app/src/time/clashes.ts` correctness, termination, and fallback:**
  - Verified `smallest` terminates in `O(log N)` outer passes (`O(N)` `clashes` calls) and always returns an inclusion-minimal clashing subset (MUS) for any monotone `clashes` function.
  - Verified `compareClashes` strictly shrinks `part` on every recursive step, memoizes visited subsets in `tried`, and terminates at `MOST_TRIES = 300`. When the cap is reached, `added` returns `true` (reports an added clash) and `remains` returns `true` (which callers negate, so the old clash stays unresolved and is never falsely reported as fixed).
  - Verified `clashes.test.ts` (400 random single-edge pairs against brute-force `everyClash`) and ran an additional `bun -e` probe over 300 random pairs with 1 to 3 edges per claim (`during`, `simultaneous`, `position` shapes): 0 mismatches.
  - Stress-tested heavy overlapping clashes on 200 to 308 events: 20 stacked backward constraints on 200 dated events hit `MOST_TRIES` and finished in 522 ms (`added = 1, gone = 0`), removing one finished in 4.7 ms (`added = 0, gone = 0`), and 12 overlapping 10-step backward chains plus a sound edge finished in 280 ms with the exact answer (`added = 0, gone = 0`).
- **Existing timeline commands and tests:** Audited all four call sites of `applyTimelineCommand`, `applyTimelineCommandKeepingProblems`, and `timelineProblemChanges` (`app/src/app/timeline-model.ts`, `app/src/time/store.ts`, `app/src/story/commands.ts`, `app/src/story/counterfactual.ts`). Confirmed no existing timeline command test expectations were weakened, and verified that replacing `problemKeys` fixes both false silence on a second clash on the same clock and false refusal on a sound order within an existing clash's years (`hierarchy.test.ts`). One narrow secondary-frame regression in `loosely` is recorded as Finding 2 (deferred).
- **Contradiction identity table:** Audited all 12 rows of the Report's table against `app/src/story/contradictions.ts`, `app/src/story/beat-contradictions.ts`, `app/src/story/counts.ts`, `app/src/time/frames.ts`, `app/src/time/hierarchy.ts`, `app/src/time/commands.ts`, and `app/src/story/counterfactual.ts`. Confirmed 10 rows hold cleanly, and reproduced two edge-case collisions/shortcuts (Findings 2 and 3, both deferred).
- **Round 1 invariants still holding:** Confirmed zero writes to storage and no mutation of frozen input stories (`counterfactual.test.ts`, `co-author-tools.test.ts`), confirmed failed/timed-out/stopped/unavailable/turned-off/rewritten rules never appear in `resolvedRuleFindings`, and verified via a `bun -e` probe that `counts.ts`'s `places` WeakMap (keyed by `timeline` and checking `known?.causes === causes`) recomputes story order when `causes` changes on a structurally shared `timeline`.
- **Not checked:** Did not run headless Chrome browser checks (`check:co-author`, `check:script`) since neither UI pages nor the sandbox worker changed in round 2.

## Finding 1: Important: Shared clock origin in `contradictionKeys` hides added and resolved timeline contradictions
Recommendation: fix now
Was: 1-6os6.1
Response: fixed in 82a808fd1466dacc808be08c68c86ea564c1a8c1
Now: fixed

Verified fixed: dated timeline contradictions on the same clock are now compared by minimal clashing claim sets (`app/src/time/clashes.ts`, `app/src/time/commands.ts`) rather than the shared clock origin, and both directions (resolving one of two dated clashes, and adding a non-strict clash beside an existing dated clash) are covered and pass.

## Finding 2: Useful: `loosely` in `timelineProblemChanges` pairs distinct `inconsistent_frame` sub-kinds on the same frame and events
Recommendation: defer

In `app/src/time/commands.ts:249-259`, `loosely` keys every `inconsistent_frame` problem by `[problem.kind, problem.frame, problem.events]`. All four `inconsistent_frame` sub-kinds in `app/src/time/frames.ts:127-191` share `kind: "inconsistent_frame"`, even though only the fourth (sync points disagreeing with frame rates) has computed numbers in its message.

Reproduced in two ways:
1. In `evaluateStoryDiff`, on a standard rate-1 secondary frame `f`, moving `b`'s dates to fix a reversed correspondence `c1` (`from: a, to: b`, `events: ["a", "b"]`) while introducing a sync-point rate mismatch on `[a, b]` pairs the two problems off and reports `addedContradictions: [], resolvedContradictions: []`.
2. In `applyTimelineCommand`, on a pausing frame where a single `setPosition` fixes a reversed correspondence `c1` (`events: ["a", "b"]`) and creates a new sync-point rate mismatch on `[a, b]`, `applyTimelineCommand` returns `ok` where `problemKeys` previously rejected it. Replacing one world-frame correspondence with another (`frame: "world", events: []`) also pairs them off.

Deferred because this only triggers on secondary time frames when one edit resolves one `inconsistent_frame` sub-kind while introducing another on the exact same `(frame, events)` tuple. Restricting the loose fallback to rate-disagreement problems (or including the sub-kind/correspondence ID) fixes it cleanly.

## Finding 3: Useful: `same` shortcut in `claimsOf` and `cycleChanges` trusts raw arrays when events are missing
Recommendation: defer

`compareClashes` skips searching any `part` whose claims all satisfy `same(claim)`. Two callers mark claims as unchanged from raw arrays instead of active edges:
- `app/src/time/commands.ts:297-305` (`claimsOf`) populates `said` from every entry in `timeline.positions` and `timeline.placements`, even when the referenced event or scene does not exist in `orderings`.
- `app/src/story/counterfactual.ts:336-343` (`cycleChanges`) builds `causes` and `changed` from `before.causes` and `after.causes` without filtering out causes whose endpoints are missing from `timeline.events`.

Reproduced with `bun -e`: if a timeline or story holds dangling positions on two frames (or a dangling cause cycle) referencing a missing event `b`, adding `b` creates a new contradiction or cause cycle whose claims all pass `same`, so `timelineProblemChanges` and `evaluateStoryDiff` report `added = []`; removing `b` while leaving those entries dangling similarly reports `gone/resolved = []`.

Deferred because normal story and timeline commands prevent creating or leaving dangling positions, placements, and causes, so this only affects sync-merged/corrupted timelines or direct `StoryView` diffs. Only setting `said` entries that already appeared in `orderings` (and filtering `causes` to existing events in `cycleChanges`) fixes it.
