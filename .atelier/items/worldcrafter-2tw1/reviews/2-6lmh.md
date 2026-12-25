---
schema: atelier.review
schema_version: 3
round: 2
commit: 92ac90c70f89c900c98218770f5296efad435c9f
reviewers:
- thread:delegated-task:command%3Amcp%3A0195a74a-b1cb-4d52-8553-2b9002cbb3fc%3Adelegate-task%3A0dbdac1e-9516-4952-9e67-a9efbd673321
model: null
verdict: approve
created_at: 2026-12-25T04:52:21.722Z
---

## Summary

Reviewed round 2 changes `fb6c0d42..92ac90c7` (`ceec6ee6` and `dbfaa356`, plus Report/docs updates) and re-verified the branch `master...92ac90c7` against round 1 findings, the Goal, and all Done when lines.

Verified:
- Read the full round 2 diff across `app/src/agent/conversation.ts`, `durable.ts`, `durable.test.ts`, `records.ts`, `runner.ts`, `app/src/talk/talk.ts`, `turn.test.ts`, `long.test.ts`, and `docs/rebuild/story-agent.md`, and traced `givenAfter`, `joinedIn`, `answersAll`, `openConversation`/`heard`/`forget`, `busy.join` serialization, and `fitting` against stop/crash/compaction/cross-device rebuild paths.
- Directly re-ran both round 1 reproductions against `createTalk`:
  1. Stopping on Step 1's `step` event after a no-tool-call answer while `"Not Mara."` was added during Step 1 now ends as `cancelled`, keeps `topic.pending` across `load("t")`, and on `resume("t")` sends `"Not Mara."` in a 2nd request and records `"Mara.\n\nIvo."`.
  2. Repeating `"Keep it short."` across turns with page close right after Step 3 saves (both with `<session>/state/*` intact and with state deleted) now keeps `topic.pending` across `load("t")`, sends both `"Ans 3."` and the 2nd `"Keep it short."` on `resume("t")`, and records `"Ans 3.\n\nAns 4."`.
- Also verified round 1's two deferred `Useful` findings were fixed cleanly: `fitting` (`dbfaa356`) preserves and slices `transcript([only])` for oversized tool-call messages, and `openConversation` (`ceec6ee6`) detects when `pi-durable`'s state lacks `host.newest` (`answerId(kept.index)`) and rebuilds state via `forget` + `seed` so superseded pre-crash answers are in context on retry (tested in `turn.test.ts`, including interrupted `forget`).
- Ran `cd app && bun run check` (`tsc --noEmit`, Biome over 764 files, 5,926 tests across 246 files — all pass) and `bun run build` (`durable` chunk 82.84 kB gzipped).
- Ran all headless Chrome trials against the fresh build: `bun run check:undo`, `bun run check:script`, `bun run check:sync`, and `bun scripts/sync-builds-trial.ts node_modules/.cache/today/app/dist` (against `c84bbb1a`) — all pass.
- Confirmed `app/src/worker/`, `app/migrations/`, and `app/src/sync/combine/` remain untouched, `approveMutations` is gone, and `@earendil-works/pi-durable` (`1.11.0`) is imported only in `src/agent/durable.ts` (plus its conformance test).
- Could not check: live LLM summarization/steering quality, real phone/live-site runs (noted as untried in the Report), and re-running `bun run measure:requests` end-to-end.

All Done when lines hold and both blocking round 1 findings are fixed with strong regression coverage. Approving.

## Finding 1: Important: Stopping a turn after a no-tool-call answer while an added message is waiting causes `load`/`resume` to drop the added message and mark the turn answered
Recommendation: fix now
Was: 1-ity8.1
Response: fixed in ceec6ee6ed4d07a0c349cce65a8280352eaef09a
Now: fixed

Verified: `answersAll` in `app/src/agent/conversation.ts` requires `(last.joined ?? 0) >= joinedCount(runs)`, `hasAnswer` in `app/src/talk/talk.ts` delegates to `answersAll`, `runner.ts` turns an `"answered"` end into `"stopped"` when `(lastRequest(steps)?.joined ?? 0) < joinedCount(session.runs)` and the turn was stopped or no new message arrived, and `openConversation` rebuilds behind-pieces state when `pi-durable` missed the saved answer. Verified by both the new matrix in `app/src/talk/turn.test.ts` and direct reproduction against `createTalk`.

## Finding 2: Important: `sentJoined` matches joined messages by text across the whole conversation, so repeating an added message's wording can drop it on reload or state rebuild
Recommendation: fix now
Was: 1-ity8.2
Response: fixed in ceec6ee6ed4d07a0c349cce65a8280352eaef09a
Now: fixed

Verified: `sentJoined` is removed; `durable.ts` tags user messages with `textSignature` (`run/<n>`, `joined/<n>`) and assistant answers with `responseId` (`step/<n>`) and passes `idsIn(messages)` to `ask` and `summarize`; `joinedIn` in `app/src/agent/runner.ts` advances the cumulative joined count strictly by ID (including joined messages compacted during `summarize`, covered in `app/src/talk/long.test.ts`). Verified by `app/src/talk/turn.test.ts` (repeated `"Keep it short."` across all stop/close saves) and direct reproduction with and without local state deleted.
