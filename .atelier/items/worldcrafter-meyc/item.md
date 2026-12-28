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

Give writers and agents the backward-verification and structural-diagnostic half of the TLA+ story engine: a deterministic pacing oscilloscope over the manuscript and an in-memory counterfactual evaluator ("if I change X or pick candidate Y, what breaks?").

See [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §7 and [design.md](../../missions/worldcrafter-whvh/design.md) §2.

Owes mission criterion 6:
- Build pure `app/src/story/pacing.ts` (zero LLM calls):
  - Computes per-scene structural delta counts (state changes, `Count` moves, `DriveTurn`s, `Knowledge` boundaries, `Relationship`/`Membership` changes, `reveals`/`implies`, `ReaderQuestion` opens/answers) via `worldStateAt`, `sceneWorldContext`, and `effectiveSceneLinks`.
  - Reports `zeroDeltaStretches`, `overduePlants`, `staleQuestions`, and `threadGaps` (Etudes / major actors absent across long stretches) as neutral diagnostic signals (never scalar scores or reasons to delete).
- Build pure `app/src/story/counterfactual.ts`:
  - Evaluates a hypothetical `WriteArgs` patch, `StoryCommand[]`, or `OpenQuestion` candidate answer against an in-memory clone of the story (never mutating `StorageAdapter`).
  - Runs `storyContradictions`, `runWorldRules` (enabled `StoryRule`s), `analyzePacing`, and disclosure-order comparison to return a structured `CounterfactualReport` (`addedContradictions`, `resolvedContradictions`, `addedRuleFindings`, `resolvedRuleFindings`, `affectedCanonAnchors`, `shiftedDisclosures`, `pacingDelta`).
- Expose both in:
  - Continuity / Pacing diagnostic UI and `OpenQuestion` candidate "Try impact" inspection (compact, Obsidian & Bone, zero overflow on 4K and Z Fold).
  - Co-author `check` / `run` script helpers so the Co-author can inspect pacing and run counterfactual "what if" diffs before committing structural reworks (also informing/superseding `worldcrafter-9vtb` once landed).

## Ready for review

- [ ] `app/src/story/pacing.ts` deterministically computes per-scene deltas, `zeroDeltaStretches`, `overduePlants`, `staleQuestions`, and `threadGaps` over typed beats and scenes, verified by unit tests.
- [ ] `app/src/story/counterfactual.ts` evaluates hypothetical edits and `OpenQuestion` candidates strictly in memory, returning exact diffs for built-in contradictions, custom TS `StoryRule` findings, `affectedCanonAnchors`, `shiftedDisclosures`, and pacing changes without touching storage.
- [ ] Continuity/Pacing view and `OpenQuestion` candidate impact preview render cleanly on 4K and Z Fold (`bun run shots <dir>` passes); Co-author tools expose pacing and counterfactual queries cleanly within schema budget.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `pacing.ts`, `counterfactual.ts`, Continuity/Pacing and `OpenQuestion` impact UI, Co-author query/script integration, and unit/UI tests.
Out: LLM-driven character simulation (`worldcrafter-cwqk`) and "What happens next" simulation UI (`worldcrafter-0tvf`).
