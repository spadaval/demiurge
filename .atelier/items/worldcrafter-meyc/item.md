---
schema: atelier.item
schema_version: 3
id: worldcrafter-meyc
title: Add deterministic pacing oscilloscope and explicit-patch counterfactual evaluator
status: open
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-zdud
- worldcrafter-dgiq
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:59.637Z
---

## Goal

Provide the deterministic structural pacing signals (needed by the Narrative Director's board and Continuity) and an explicit-patch counterfactual evaluator ("if I apply this hypothetical edit, what invariants, custom rules, canon anchors, and disclosures change?") without mutating stored data or closing `worldcrafter-9vtb`.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 4, [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §7, and [design.md](../../missions/worldcrafter-whvh/design.md) §2.

Owes mission criterion 8:
- Build pure synchronous `app/src/story/pacing.ts` (zero LLM calls):
  - Computes per-scene structural delta counts (state changes, `Count` moves, `DriveTurn`s, `Knowledge` boundaries, `Relationship`/`Membership` changes, `reveals`/`implies`, `ReaderQuestion` opens/answers) over `worldStateAt`, `sceneWorldContext`, and `effectiveSceneLinks`.
  - Reports `zeroDeltaStretches`, `overduePlants`, `staleQuestions`, and `threadGaps` as neutral diagnostic signals (never scalar fitness scores).
- Build `app/src/story/counterfactual.ts` with clean sync/async separation:
  - Pure synchronous `evaluateStoryDiff(before, after)` reporting `addedContradictions`, `resolvedContradictions`, `affectedCanonAnchors`, `shiftedDisclosures`, and `pacingDelta`.
  - Async `evaluateCounterfactual(story, patch, { sandbox? })` applying an explicit hypothetical `WriteArgs` / `StoryCommand[]` patch to an in-memory clone (never touching `StorageAdapter`), running `evaluateStoryDiff`, and optionally running enabled `StoryRule`s via `runWorldRules` while explicitly separating `ruleErrors` and `skippedRules` from `resolvedRuleFindings` (a timed-out or errored rule is never reported as resolved!).
  - Clearly distinguishes choosing an `OpenQuestion` candidate answer (which records the decision/history) from applying an explicit hypothetical patch (which changes world state). Leaves `worldcrafter-9vtb` (proposing downstream repairs) open for Sumeet.
- Surface a compact **Pacing** fold inside Continuity (with clickable scene links and `shots.ts` fixture) and expose pacing + explicit-patch counterfactual helpers to Co-author `check` / `run` within the `<= 16,500` char mission ceiling.

## Ready for review

- [ ] `app/src/story/pacing.ts` deterministically computes per-scene deltas, `zeroDeltaStretches`, `overduePlants`, `staleQuestions`, and `threadGaps` over typed beats and scenes, verified by unit tests.
- [ ] `app/src/story/counterfactual.ts` separates pure synchronous `evaluateStoryDiff` from async `evaluateCounterfactual`, applies explicit hypothetical patches strictly in memory without touching storage, reports exact diffs for built-in contradictions, custom TS rule findings, `affectedCanonAnchors`, `shiftedDisclosures`, and `pacingDelta`, and explicitly reports `ruleErrors` / `skippedRules` separately from `resolvedRuleFindings` (tested with a timing-out/throwing rule).
- [ ] Continuity's Pacing fold renders cleanly on 4K and Z Fold (`shots.ts` fixture passes); Co-author tools expose pacing and counterfactual queries with `eval-coauthor.ts --measure-only <= 16,500` chars; `worldcrafter-9vtb` remains untouched.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `pacing.ts`, `counterfactual.ts`, Continuity Pacing fold + `shots.ts` fixture, Co-author query/script integration, and unit/UI tests.
Out: Standalone `OpenQuestion` candidate-preview UI or downstream-repair automation (`worldcrafter-9vtb`), LLM actor simulation (`worldcrafter-cwqk`), and Simulation UI (`worldcrafter-0tvf`).
