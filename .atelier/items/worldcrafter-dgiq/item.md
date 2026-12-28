---
schema: atelier.item
schema_version: 3
id: worldcrafter-dgiq
title: Add StoryRule records, sandboxed TypeScript rule runner, and Co-author rule tools
status: building
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-zdud
implementers:
- thread:delegated-task:command%3Amcp%3Ac9efb7f3-dd61-4006-8736-971c80c1bd63%3Adelegate-task%3Ac32f5a0e-a17d-4538-a153-4d021dea00d2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:51.763Z
---

## Goal

Add the `StoryRule` data layer and pure sandboxed TypeScript world ruleset engine so worlds can define and run custom executable invariants safely inside Demiurge's Web Worker sandbox without bloating the main bundle, breaking synchronous `storyContradictions`, or executing untrusted code in the CLI.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 3 and [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §§1, 2.3, 3, and 6.

Owes mission criterion 6:
- Add `StoryRule` (`StoryRecordKind`: `"rule"`, key `rule/<encodedRuleId>`, ref `rule:<id>`) across all 9 mandatory registration points + `agent/proposals.ts` (`proposalSnapshot` omitting empty `rules`) + `trial-steps.ts` + `combine-trial.ts` + `d2b622d0` `sync-builds-trial.ts`.
- Build `app/src/story/rules.ts` (never importing `agent/` directly; accepts an injected `RuleSandbox`):
  - Dynamically import `sucrase` (`transforms: ["typescript"]`) ONLY when enabled rules exist (measure and report the lazy chunk's minified+gzipped size; if `> 200 KB` gzipped, fall back to plain JS rules with JSDoc types).
  - Pre-serialize a JSON-safe `RuleWorldSnapshot` (converting `Map`s from `worldStateAt` into plain objects while preserving `ValueState` certainty/candidates/reasons) and wrap it in a frozen synchronous-in-worker `RuleWorld` facade (`story`, `stateAt`, `valueOf`, `inventoryOf`, `sceneAt`, `compareEvents`, `span`).
  - Execute every rule via ONE synchronous-in-worker signature `(world: RuleWorld) => RuleFinding[]` inside `script-sandbox.ts` (2,000 ms per rule / 5,000 ms total timeout), isolating `syntax`, `runtime`, `timeout`, and `invalid_return` into `RuleRunError`.
- Keep `storyContradictions(story)` synchronous for all 7 callers, and add an in-memory async `WorldRulesService` caching `(status, lastRunAt, findings, errors)` by `(storyDigest, rulesDigest)`.
- **CLI security:** In `scripts/story.ts`, NEVER execute stored `StoryRule` code in-process via `scriptInPlace`; list enabled rules as `"not executed outside browser sandbox"` (tested with an enabled infinite-loop rule). Restrict `scriptInPlace` strictly to unit tests on trusted fixtures.
- Add starter rule templates (`app/src/story/rule-templates.ts`: co-location, held-object, canon-anchor prerequisite) verified through the real browser bridge.
- Expose `rules` in Co-author `write`, `read`, `search`, and `check` (documenting the exact `RuleWorld` API and `RuleFinding` shape for the Co-author, keeping total prompt + tool overhead `<= 16,500` chars).
- Extend `bun run check:script` in headless Chrome to prove network/storage/DOM isolation and infinite-loop termination for `StoryRule` execution.

## Ready for review

- [ ] `StoryRule` (`StoryRecordKind`: `"rule"`) is registered across all 9 mandatory points + `proposalSnapshot` (untouched worlds write no `rule` records or empty `rules` arrays) and passes `combine-trial.ts` (with `trial-steps.ts` rule steps) and `d2b622d0` `sync-builds-trial.ts`.
- [ ] `app/src/story/rules.ts` strips TS types via lazy-loaded `sucrase` (exact chunk size reported; fallback applied if `> 200 KB` gzipped), passes a JSON-safe `RuleWorldSnapshot` (no `Map`s; `ValueState` certainty preserved) to the single synchronous-in-worker `(world: RuleWorld) => RuleFinding[]` contract, and isolates `RuleRunError`s without mutating storage. `storyContradictions` stays synchronous; `WorldRulesService` caches async runs in memory.
- [ ] `scripts/story.ts` never executes stored rules via `scriptInPlace` and reports enabled rules as not executed outside the browser sandbox, verified by a CLI test with an enabled infinite-loop rule.
- [ ] All three starter rule templates (co-location, held-object, canon-anchor) pass through the real browser sandbox bridge and catch seeded violations.
- [ ] Co-author `write`/`read`/`search`/`check` support rules, expose the `RuleWorld` API contract to the model, and keep `eval-coauthor.ts --measure-only` `<= 16,500` chars.
- [ ] Extended `bun run check:script` passes in headless Chrome; `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `StoryRule` schema + 9 registrations + sync/proposal trials, lazy `sucrase` + `rules.ts` + `RuleWorldSnapshot` + `WorldRulesService`, CLI non-execution guard, starter templates, Co-author rule tools, and `check:script` browser security trial.
Out: World Rules UI & Continuity page (`worldcrafter-oblq`), pacing/counterfactuals (`worldcrafter-meyc`), and simulation (`worldcrafter-cwqk`).
