---
schema: atelier.review
schema_version: 3
round: 1
commit: ad9e73383cd156aa6a039f83e6db97efd2290f9d
reviewers:
- thread:delegated-task:command%3Amcp%3A96c5363e-8811-4f2e-bb8f-dd610e68bb7a%3Adelegate-task%3A8fe30de2-bc47-47cd-a8c2-a49738ae8a53
model: null
verdict: approve
created_at: 2026-12-21T03:42:44.632Z
---

## Summary

- **Complexity:** medium — threads an optional agent-log callback through `story/tools.ts` and `story/store.ts`, adds per-adapter session locking and step-bound atomic provenance checks in `agent/runner.ts` and `agent/records.ts`, and updates docs and tests.
- **Value:** high — fixes both deferred findings from `worldcrafter-667u/1-z9kc` (eliminating replay of already-committed mutations that could overwrite a newer writer edit, and preventing concurrent runners on one adapter from racing on a session).
- **Risk of merging it:** low — v1 session and step records stay readable, legacy unanswered mutations fail safe (`not_ready`) until explicitly declined, direct story commands keep their existing behavior, and all automated checks pass.

The value outweighs the complexity and risk.

### What I checked

- Read the full diff (`master...ad9e73383cd156aa6a039f83e6db97efd2290f9d`) and surrounding context in `app/src/agent/records.ts`, `app/src/agent/runner.ts`, `app/src/agent/replay.ts`, `app/src/agent/atomic-tools.test.ts`, `app/src/story/store.ts`, `app/src/story/tools.ts`, `app/src/story/stored-prose.ts`, `app/src/storage/memory.ts`, `app/src/storage/indexeddb.ts`, `app/src/app/bible.ts`, `app/src/workspace/connected-storage.ts`, `app/src/talk/talk.ts`, and `docs/rebuild/story-agent.md`.
- Verified atomicity and rollback: `executeStoryCommand` runs `prepareLog` inside the per-adapter writer queue (`serialised`) after `prepareRemoval` and validation, and appends the prepared `session` and `step` `saveAgentRecord` writes to the single `storage.batch` call (including no-op mutations with zero story writes). Confirmed `storedProse` reads only `storage.documents` (no re-entrant queue deadlock), `onEvent` and in-memory `session`/`step` updates wait until commit succeeds, and `prepared.rollback()` runs when the batch fails.
- Verified session ownership: `activeSessions` (`WeakMap<StorageAdapter, Set<string>>`) shares busy state across all runners on the same adapter for `start`, `send`, `configure`, and `resume`, releases in `finally` on all exits, and leaves unrelated sessions and manual story edits unblocked while awaiting model calls.
- Verified v1 compatibility, mode gating, and provenance binding: `AGENT_RECORD_VERSION` remains `1`; `readSession` accepts omitted `mode` and `"execute"` while rejecting `"stage"` and unknown modes; `readSession` and `readStep` verify record identity (`sessionId` and step index); `atomicStep` binds `mode: "execute"` and `executionId` across `session` and `step` and checks `conversationCalls`, `turn.tool_calls`, `step.calls`, and `waiting` before allowing a resumed mutation. Unmarked legacy mutations (even when stopped for approval) return `not_ready`, can be explicitly declined via `resume(id, { decline })`, and allow subsequent fresh turns to commit atomically.
- Checked `docs/rebuild/story-agent.md` against the implementation; the documented locking, atomic commit, legacy recovery, and removed limitation match the code.
- Ran `bun run check` in `app/`: `tsc --noEmit`, `biome check` (381 files), and `bun test` (2,575 pass, 0 fail across 133 files, including all 10 new tests in `app/src/agent/atomic-tools.test.ts`) all passed.
- Could not check live browser/provider execution; tests cover simulated model responses against memory storage and `fake-indexeddb`.

No findings.
