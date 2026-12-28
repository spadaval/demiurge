---
schema: atelier.item
schema_version: 3
id: worldcrafter-dgiq
title: Add StoryRule records and pure sandboxed TypeScript world ruleset runner
status: open
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-10u4
- worldcrafter-zdud
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:51.763Z
---

## Goal

Enable worlds to define their own executable invariants ("world laws": magic costs, travel-time bounds, co-location, institutional authority, custom constraints) in pure TypeScript, executed safely inside Demiurge's isolated Web Worker sandbox and surfaced alongside built-in contradictions.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 3, [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §§2.1, 3, and 6, and [design.md](../../missions/worldcrafter-whvh/design.md) §2.

Owes mission criterion 5:
- Add `StoryRule` (`StoryRecordKind`: `"rule"`, key `rule/<encodedRuleId>`, `RefKind`: `"rule"`): `{ id, name, description, enabled, code, tags? } & AuthoredTimes`, registered across all **9** mandatory registration points (with sync/combine and cross-build trials).
- Build `app/src/story/rules.ts` executing pure read-only `(world) => RuleFinding[]` TypeScript rules:
  - Strip TypeScript syntax with a lightweight zero-WASM pure-JS stripper (`ts-blank-space` or equivalent verified small bundle) before handing JS to `script-sandbox.ts` (browser) or `script-in-place.ts` (CLI/tests).
  - Provide a memoized read-only `world` API (`getStory`, `stateAt`, `sceneAt`, `compareEvents`, `span`) with per-rule and total timeouts, fail-safe `RuleRunError` isolation (`syntax`, `runtime`, `timeout`, `invalid_return`), and zero access to storage, network, or mutation.
- Provide optional starter rule templates (`app/src/story/rule-templates.ts`): co-location check (using `TimeEvent.location` + `EntityState.location`), held-object check (`Participant` object + `EntityState.heldBy`), and canon-anchor prerequisite check.
- Surface rule findings in Continuity/Contradictions, add a clean Obsidian & Bone **World Rules** UI (toggle, edit, test-run, add from starter template, delete with Undo), and expose `rules` in Co-author `write`/`read`/`search`/`check` (keeping prompt + tool schema compact).
- Extend `bun run check:script` to verify in the built browser app that a malicious `StoryRule` cannot reach the network, `localStorage`, IndexedDB, or DOM, and that an endless loop is stopped cleanly without hanging the app.

## Ready for review

- [ ] `StoryRule` (`StoryRecordKind`: `"rule"`) is registered across all 9 mandatory registration points, preserves untouched-world compatibility with base `master`, and passes `combine-trial.ts` and `sync-builds-trial.ts`.
- [ ] `app/src/story/rules.ts` strips TypeScript types with a small zero-WASM bundle, executes rules through `script-sandbox.ts` (browser) / in-place host (tests/CLI) against the memoized read-only `world` API, isolates syntax/runtime/timeout/invalid-return errors into `RuleRunError`, and never mutates storage.
- [ ] Starter rule templates (co-location, held-object, canon-anchor prerequisite) execute cleanly and catch seeded violations in tests.
- [ ] World Rules UI and Continuity/Contradictions integration pass `bun run shots <dir>` on 4K and Z Fold (`DESIGN.md` compliant, zero explanatory filler); Co-author `write`/`read`/`search`/`check` manage rules and return custom rule findings.
- [ ] Extended `bun run check:script` passes in headless Chrome proving network/storage/DOM isolation and endless-loop termination for `StoryRule` execution.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `StoryRule` schema + 9 registrations, runtime TS type-stripping + sandboxed rule runner, starter templates, Rules UI + Continuity integration, Co-author integration, `check:script` extension, and sync/combine trials.
Out: In-browser full `tsc` type-checking, state-mutating rules, pacing/counterfactuals (`worldcrafter-meyc`), and D&D simulation (`worldcrafter-cwqk`).
