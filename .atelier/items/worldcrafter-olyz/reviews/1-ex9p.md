---
schema: atelier.review
schema_version: 3
round: 1
commit: 78ebebbfb6b5c8fc7eef8d2e44ee3227c8b2b23f
reviewers:
- thread:delegated-task:command%3Amcp%3A2c437ae9-9b60-4f0c-919f-133ea1387cc3%3Adelegate-task%3Ad3a5ac4b-267d-4d25-a72c-2a0c25908a73
model: gemini-4-neon
verdict: conditional
created_at: 2026-12-23T03:45:30.553Z
---

## Summary

Reviewed the full diff (`master...78ebebbfb6b5c8fc7eef8d2e44ee3227c8b2b23f`, 23 files) against the Goal, Scope, and all six Done when lines in `.atelier/items/worldcrafter-olyz/item.md`.

Verified locally:
- Ran `cd app && bun run check`: `tsc --noEmit`, Biome (`490` files, no fixes), and `4,578` tests across `176` files passed with `0` failures.
- Ran `git diff --check master...78ebebbfb6b5c8fc7eef8d2e44ee3227c8b2b23f`: clean.
- Grepped `app/`, `README.md`, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/` for remaining `max_tokens`, `maxTokens`, `max_output_tokens`, `max_completion_tokens`, `Max output`, and `400` output-limit references across documents, story trees, Talk, the story agent, bookkeeping, the Cloudflare Worker, and `app/scripts/subscriptions.ts`.
- Verified every text-generating request path goes through `buildRequest` (`app/src/llm/client.ts`), which strips `max_tokens` and omits the old `400` fallback; `testConnection` (`app/src/llm/connection.ts`) explicitly keeps `max_tokens: 16`; hand-edited raw requests through `ContextViewer` / `sendEdited` are not rewritten and still pass `checkRequest`.
- Verified `replyRoom(contextTokens)` (`Math.min(4096, Math.floor(contextTokens / 4))`) in `app/src/llm/client.ts` (`checkRequest`), `app/src/app/generation.ts` (`writingBudget`), and `app/src/trees/request.ts` (`budgetOf`) with `validLimit` (`>= 1024`) leaving positive input room, and confirmed `replyRoom` is never sent.
- Verified `app/scripts/subscriptions.ts` uses `model.maxTokens` when `body.max_tokens` is absent and checked `@earendil-works/pi-ai` (`openai-responses.js` and `simple-options.js`) to confirm `streamSimple` clamps `maxTokens` to remaining context and omits unsupported fields on ChatGPT sign-in.
- Verified `app/src/app/sampler-fields.tsx` removes the "Max output tokens" field and refuses `max_tokens` in Sampler JSON, `app/src/app/story-trees.ts` drops the Settings link and rewords the `finishReason === "length"` notice, and `app/src/app/anchored-talk.app.test.tsx` matches the `happyDOM.setViewport` pattern used in other viewport tests.
- Reproduced Finding 1 directly against `78ebebbfb6b5` via `bun -e` against `nextTurnEdits`, `createAgentDefaultsStore`, and `readSession`.

Not verified: live inference against real provider endpoints (e.g., Featherless, OpenRouter, or loopback ChatGPT/Grok OAuth) to observe server-side default limits when `max_tokens` is omitted.

## Size and Verdict

- **Complexity:** low — removes `max_tokens` defaults, UI field, and per-caller caps cleanly across existing request builders and adds one small helper (`replyRoom`) with no new moving parts.
- **Value:** high — directly resolves the user-reported bug where scenes were cut off around 300 words by default.
- **Risk of merging it:** low — fails visibly if a provider requires an explicit limit or runs long, and is easy to revert; no stored user writing is altered or lost.

Value clearly outweighs cost and the scope is well-contained. One `fix now` finding remains in Talk's next-turn request editor and saved Talk sampler readers; the required fix is small and exact, so this review approves conditionally.

## Finding 1: Important: Talk's next-turn request editor accepts, saves, and displays `max_tokens` even though `buildRequest` drops it

Recommendation: fix now

While Settings refuses `max_tokens` (`app/src/app/sampler-fields.tsx:52-55`) and `parseProfile` strips it on read (`app/src/generate/profile.ts:69`), Talk's own sampler editor and saved Talk sampler readers were missed:

1. **Typing `max_tokens` in Talk's Next-turn slip is accepted and saved, then silently ignored:** In `app/src/generate/agent-slip.tsx:468-511`, `BUILT_KEYS` guards against keys that `"would be saved and never sent"`, but does not include `max_tokens`. Entering `{"max_tokens": 500}` in Talk's Next-turn slip `Sampler (JSON)` (for "This session" or "Profile default") succeeds without error (`nextTurnEdits` returns `Ok`), saves `max_tokens` into the session or `agent-defaults`, displays it back on subsequent turns, and silently discards it in `buildRequest` when sent.
2. **A `max_tokens` saved earlier in a Talk session or Talk profile default still displays as active:** Neither `readSession` (`app/src/agent/records.ts:276-282`) nor `roleDefaults` (`app/src/agent/defaults.ts:81-91`) drops `max_tokens` from `sampler`. Opening Talk's Next-turn slip on an older session or default (`app/src/talk/talk.ts:1357`) shows `"max_tokens"` in `Sampler (JSON)` as if it applies, and an older Talk profile default containing only `max_tokens` still triggers the `"Talk has profile defaults from the request editor. Saved sampling values take precedence."` notice in Settings (`app/src/app/model-settings.tsx:697-704`).

Reproduced directly against `78ebebbfb6b5` via `bun -e`: `nextTurnEdits` returned `Ok` for `{"max_tokens": 500}`, `createAgentDefaultsStore.get` returned `sampler: { max_tokens: 800 }`, and `readSession` returned `sampler: { temperature: 0.7, max_tokens: 400 }`.

**Condition to merge:**
- In `app/src/generate/agent-slip.tsx` (`nextTurnEdits`), refuse `"max_tokens" in parsed` with the same reason as Settings (`"Remove max_tokens. Demiurge doesn’t limit how much a model writes."`).
- Strip `max_tokens` when reading `sampler` in `app/src/agent/records.ts` (`readSession`) and `app/src/agent/defaults.ts` (`roleDefaults`) — omitting `sampler` when no keys remain in `roleDefaults` so Settings doesn't show a stale Talk-overrides notice for a dropped limit.
- Add tests covering `nextTurnEdits` rejecting `max_tokens` and `readSession` / `createAgentDefaultsStore` dropping a saved `max_tokens`.

## Finding 2: Useful: Regenerating or inspecting a pre-existing passage request shows a "model settings have changed" notice

Recommendation: defer

Because `addressedTo` (`app/src/llm/client.ts:229`) returns `false` whenever `OUTPUT_LIMIT in request.body`, opening the Request slip or regenerating any passage created by an older build (which saved `max_tokens: 400`) strips `max_tokens` via `retarget` but also sets `retargeted: true` (`app/src/generate/generator.ts:413-424`). That shows `"The model settings have changed since this request was made, so it now goes to the server and model set there..."` (`app/src/app/generation-ui.tsx:366-373`, `app/src/generate/describe.ts:58`) even when the writer has not changed server or model. It happens at most once per pre-upgrade segment and does not send `max_tokens`, so keeping `addressedTo`/`retarget` simple is acceptable for merge.
