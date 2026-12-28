---
schema: atelier.item
schema_version: 3
id: worldcrafter-dgiq
title: Add StoryRule records, sandboxed TypeScript rule runner, and Co-author rule tools
status: in_review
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

- [x] `StoryRule` (`StoryRecordKind`: `"rule"`) is registered across all 9 mandatory points + `proposalSnapshot` (untouched worlds write no `rule` records or empty `rules` arrays) and passes `combine-trial.ts` (with `trial-steps.ts` rule steps) and `d2b622d0` `sync-builds-trial.ts`.
- [x] `app/src/story/rules.ts` strips TS types via lazy-loaded `sucrase` (exact chunk size reported; fallback applied if `> 200 KB` gzipped), passes a JSON-safe `RuleWorldSnapshot` (no `Map`s; `ValueState` certainty preserved) to the single synchronous-in-worker `(world: RuleWorld) => RuleFinding[]` contract, and isolates `RuleRunError`s without mutating storage. `storyContradictions` stays synchronous; `WorldRulesService` caches async runs in memory.
- [x] `scripts/story.ts` never executes stored rules via `scriptInPlace` and reports enabled rules as not executed outside the browser sandbox, verified by a CLI test with an enabled infinite-loop rule.
- [x] All three starter rule templates (co-location, held-object, canon-anchor) pass through the real browser sandbox bridge and catch seeded violations.
- [x] Co-author `write`/`read`/`search`/`check` support rules, expose the `RuleWorld` API contract to the model, and keep `eval-coauthor.ts --measure-only` `<= 16,500` chars.
- [x] Extended `bun run check:script` passes in headless Chrome; `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `StoryRule` schema + 9 registrations + sync/proposal trials, lazy `sucrase` + `rules.ts` + `RuleWorldSnapshot` + `WorldRulesService`, CLI non-execution guard, starter templates, Co-author rule tools, and `check:script` browser security trial.
Out: World Rules UI & Continuity page (`worldcrafter-oblq`), pacing/counterfactuals (`worldcrafter-meyc`), and simulation (`worldcrafter-cwqk`).

## Report

A world can have rules of its own, written in TypeScript, and the co-author can write, read, find, check and remove them. A rule runs only in the browser's sandbox, over a copy of the story. In Chrome none reached the network, storage or the page, and one that never ends is stopped after 2 seconds. The CLI names the rules and never runs one. Nothing shows a rule in the app yet: that is `worldcrafter-oblq`.

No existing test expectation changed. How it works is in `docs/rebuild/world-rules.md`.

### Tests for what must hold

| What must hold | Test |
|---|---|
| A rule can't reach anything | `bun run check:script`, "A rule tried to reach". `agent/rule-sandbox.test.ts` "what a rule sends through the port itself is no answer" |
| Stored rules never run outside the sandbox | `scripts/story.test.ts` "are written and read, and never run, not even one without an end". `agent/co-author-tools.test.ts` "without a sandbox check names them and runs none" |
| `story/` doesn't import what runs code | `story/rules.test.ts` "the story's own files don't import what runs code" |
| `storyContradictions` is synchronous and unchanged | `story/rules.test.ts` "the app's own contradictions answer at once and never hold a rule" |
| Runs are kept in memory only | `story/rules.test.ts` "keeps the last run by the story and its rules, and stores nothing" and "two asked at once are one run, and a late one never covers a newer" |
| An untouched world stores nothing new | `story/rule-records.test.ts` "stores none, writes no list, and gives none to a reader of it". `spec-fields.test.ts` and the `d2b622d0` review fixture are unchanged and pass |
| A failure names its rule, the others run, and it never counts as passing | `agent/rule-sandbox.test.ts` "each way is told apart and names the rule and the line" and "the others still run, and it is never counted as passing" |
| Doubts stay doubts in the snapshot | `agent/rule-sandbox.test.ts` "it says what the app says of …, doubts included", against the app's own functions |
| The starters find what breaks them, and nothing in a sound world | `agent/rule-sandbox.test.ts` "… finds what breaks it, and nothing where nothing does", and again in `check:script` through the real bridge |
| A review can neither write a rule nor refer to one | `agent/proposals.test.ts`, by that name |

### Size

| | Before | After |
|---|---|---|
| Main chunk, gzip | 554.03 kB | 562.38 kB |
| `requests` chunk, gzip | 276.39 kB | 277.09 kB |
| `sucrase`, in a worker file of its own | none | 202.28 kB, 45.97 kB gzip |

`sucrase` is under 200 KB, so the plain JavaScript fallback isn't used. It is loaded when a rule runs. The offline service worker does download it with the rest of the app.

The prompt and tools went from 14,293 to 14,593 characters, 300 of the 900 allowed: `write` about 211, `check` 54, `read` 28 and `search` 7. The full `RuleWorld` contract isn't in the prompt. The co-author gets it by reading `rules`, and `write` tells it to.

### Time, in Chrome

| Ten rules on | In all | Of which the snapshot | Snapshot size | Page quiet for at most |
|---|---|---|---|---|
| The lighthouse, 3 scenes | 77 ms | 1 ms | 11 kB | 15 ms |
| The Ninefold, 8 scenes | 75 ms | 1 ms | 13 kB | 14 ms |
| 200 scenes and 300 events | 577 ms | 395 ms | 1,268 kB | 39 ms |

Twelve endless rules and one more ended at 5,002 ms: twelve `timeout`, one `not_run`.

### Checks

- `bun run check`: 6814 pass, 1 skip, 0 fail, 6815 tests in 283 files.
- `bun run build`: "built in 1.11s".
- `bun run check:script`: PASS.
- `trial-sweep.ts`, seeds 1 to 1000 at 80 steps, ordinary, `deletions`, `beats` and `rules`, by the rule alone and on real storage: 0 failed in all eight. 4,000 more `rules` seeds by the rule alone: 0 failed.
- `sync-builds-trial.ts`: passed against `d2b622d0`, with rules in it, and against `405ec020`.

The sweeps and the sync trials ran before the last code commit, which moved reading a rule's code into a worker and touched no storage or sync code.

### What the plan missed or had wrong

- More places need the new kind than it lists: `story/write.ts`, `write-schema.ts`, `as-written.ts`, `mentions.ts`, `reading.ts`, `authoring.ts`, `tools.ts` and `tool-schema.ts`, `agent/doing.ts`, `talk/scope.ts`, `app/inspector-model.ts`, `inspector-parts.tsx` and `record-page.tsx`, the CLI's edit specs, and `GROUPS` in `undo/describe.ts`.
- `RefKind` had to be split, so that a stored link still refuses `rule`.
- `agent/script.ts` had to pass the rules on to the calls a script makes. The trial in the built app found this.
- It ran `sucrase` on the page. 40 nested `<T>(a = ` take it hours to read, which would hang the tab. It now runs in a worker that is stopped with the rule's 2 seconds.
- Written out plainly, the snapshot of 200 scenes was 19.8 MB. Keeping each value once makes it 1.3 MB.
- Rules needed nothing in `merge.ts`'s `TOGETHER`, `trash.ts`, `wiki.ts` or the cascades.

### Done differently

- There is a fifth kind of error, `not_run`, for a rule that never started, so that it can't be taken for one that passed.
- `world.story` is the active story with the beats' links among each scene's, and without rules or Trash.
- Removing a rule takes it out at once, with Undo. It doesn't go to the Trash.
- The snapshot is made before the 5 seconds start.
- `check` on a rule's own ref runs it also when it is off, so that one can be tried first.

### Known limits

- A rule can use a processor and memory for its 2 seconds.
- An ID in a rule's code isn't changed when its record is folded into another.
- Types are taken out and not checked. A wrong name shows as a `runtime` error or as a rule that finds nothing.
- No live model ran, so how well one writes rules isn't known.
- Text can be lost when a deleted record's ID is used again while another device undoes the deletion. This was there before: a trial with facts instead of rules loses it too. It is filed as `worldcrafter-dbrn` on this branch, and the `rules` trial step uses fresh IDs so that it tests rules.
