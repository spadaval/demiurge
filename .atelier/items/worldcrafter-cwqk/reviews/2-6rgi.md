---
schema: atelier.review
schema_version: 3
round: 2
commit: b353a979ffe59681622e6a631ce8f2ca25ff0ef5
reviewers:
- thread:delegated-task:command%3Amcp%3A16ffd1e1-d491-4dd4-9790-a7a7a1616f62%3Adelegate-task%3A2135b112-cc28-4b79-bdf1-07874f2254de
model: gemini-4-neon
verdict: approve
created_at: 2026-12-28T15:35:57.719Z
---

## Summary

I reviewed round 2 commit `0f218182` (`app/src/story/learning.ts`, `app/src/story/actor-sim.ts`, `app/src/story/director-board.ts`, `app/src/agent/simulate.ts`, `app/src/story/fixtures/blindfold.ts`, `app/src/story/actor-sim.test.ts`, `app/src/agent/simulate.test.ts`, `app/src/agent/simulate-review.test.ts`, `docs/rebuild/simulation.md`) along with `app/src/llm/client.ts`, `app/src/worker/proxy.ts`, `app/src/story/world-state.ts`, `app/src/story/scene-links.ts`, `app/src/story/counts.ts`, `app/src/story/trash.ts`, `app/src/story/simulation.ts`, `app/src/agent/co-author-tools.ts`, and `app/src/agent/runner.ts`.

Verification run:
- `bun scripts/eval-coauthor.ts --measure-only`: 2,098 system prompt + 13,853 tool definitions = 15,951 characters (15,960 serialized), under the 16,500 ceiling.
- Adversarial script against `buildActorContext` and `playerRequest`: tested every `SECRETS` kind at 1, 2, and 3 levels of nesting, cycles, inner `Knowledge` records starting at or after the moment, ending before it, or uncertain, nested future or uncertain `drive` and `count` records, nested undated future `version`, nested versioned/forgotten/later-realized events, and hostile `sampler` keys (including `tools`, `functions`, `tool_choice`, `response_format`, `grammar`, `json_schema`, `plugins`, `prompt`, `messages`, `constructor`, `toString`, wrong-type values, and `provider`/`reasoning` objects). Result: zero leaks (`LEAKS: NONE`).
- `bun run types` and `bun run lint`: both passed with 0 errors.
- `bun test src/story/ src/agent/ src/layers/ scripts/eval-coauthor.test.ts`: 1,861 pass, 0 fail across 73 files.
- `bun run build`: built in 1.78s.

What holds:
- **Shared `standing` in `learning.ts`:** `standing(own, version, shown)` implements the ruled precedence (`own` holding, else `own` non-empty -> `not_now`, else `version`, else `shown`, else `never`). `viewpointGap` is behavior-identical to `master` for every existing caller, and zero existing `viewpointGap` tests (`viewpoint.test.ts`, `scene-check.test.ts`, `bible.test.ts`) were edited. The only edited existing tests are for adding the `simulate` tool (`doing.test.ts`, `prose-tools.test.ts`, `runner.test.ts`, `scenarios.test.ts`) and its prompt budget (`prompt.test.ts`, `eval-coauthor.test.ts`).
- **Single `allowed` gate in `actor-sim.ts`:** Every `Knowledge.what` kind goes through `allowed` (and top-level event text uses the same `knows`/`truth`/`accounts` functions). Nested `Knowledge` checks `found?.state.status === "holds"`, cycle guards with `within`, and gates every target through `allowed`, which enforces `holding(ref)`, `knows`/`accounts`, and `world.drives`/`world.counts` holding state. No record words reach a Player outside `allowed` and `worldStateAt`'s holding checks.
- **Sampler allowlist (`SENT`) in `simulate.ts`:** `sent()` checks `Object.hasOwn(SENT, key)` and each value's type on both `profile.sampler` and `model.sampler`, excluding `tools`, `functions`, `tool_choice`, `response_format`, `grammar`, `json_schema`, `plugins`, `prompt`, `messages`, `max_tokens`, and prototype keys. OpenRouter's `provider` and `reasoning` pass only as nested plain objects in `body.provider` and `body.reasoning`; neither `llm/client.ts` nor `worker/proxy.ts` lifts nested keys to top-level `tools`, `messages`, or `prompt`, and `buildRequest` sets `messages`, `model`, and `stream` afterward with `tools: []` omitted.
- **Director's board:** `directorBoard` includes event tags and falls back to a synthetic step with fixed numeric `threshold` when two unordered earlier count changes agree (`state.since === null`). (A `more_than_half` threshold with fixed `total` on two agreeing unordered count changes is still skipped, noted as a minor non-blocking limitation matching the code comment.)
- **Round 1 guarantees preserved:** Two-message Player calls with no tools or history under every profile, zero story or story-change-log writes, typed errors and named dropped parts for malformed or invalid replies, cancellation closing in-flight connections, and `proposalCommands` adding beats as one batch and one Undo.

What I could not check:
- No live model ran, and I did not re-run the browser checks (`check:co-author`, `check:script`) or tests outside `src/story/`, `src/agent/`, `src/layers/`, and `scripts/eval-coauthor.test.ts`.

## Finding 1: Critical: Nested knowledge records leak unheard versions, drives, candidates, future events, and deeper secrets into Player requests
Recommendation: fix now
Was: 1-6p83.1
Response: fixed in 0f2181822d3c5b3f862990aef5673d845bfe63b4
Now: fixed

## Finding 2: Important: Character belief and event knowledge diverge from learning.ts, and participation leaks events whose Knowledge record starts later or ended earlier
Recommendation: fix now
Was: 1-6p83.2
Response: fixed in 0f2181822d3c5b3f862990aef5673d845bfe63b4
Now: fixed
