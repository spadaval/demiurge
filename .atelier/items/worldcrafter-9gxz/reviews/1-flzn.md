---
schema: atelier.review
schema_version: 3
round: 1
commit: b7a240dea189cde7fe8d3cf83271c3833ef5d424
reviewers:
- thread:delegated-task:command%3Amcp%3Ae234c6d0-274d-4ef5-9b3d-7029e59230c3%3Adelegate-task%3Ae5bbc61a-0eb6-488d-95c0-6c598eb909e8
model: null
verdict: approve
created_at: 2026-12-25T05:29:57.442Z
---

## Size

- **Complexity:** medium — adds an optional per-message `about` field, per-message context assembly (including joined messages and cross-device history), an incremental subject reader for listing, and a fix to `pending.first` renumbering during sync combine across `talk/`, `agent/`, `sync/combine/`, and `app/`.
- **Value:** high — mission `worldcrafter-9t1b` (decision 4) requires one conversation to follow the writer across pages while remaining listed on every page it was about, and `worldcrafter-f31n` builds the sidebar directly on this contract.
- **Risk of merging it:** medium — touches discussion records, pending-turn context, and sync combining, where a format mistake could stop older devices from syncing; the risk is well mitigated by keeping `pending.context.packet.scope` at the topic's scope and proving interoperability against both `c84bbb1a` and `e8e2010b` in headless Chrome.

The value outweighs the complexity and risk: the shape avoids any Worker, database, or topic-version change while giving `worldcrafter-f31n` the exact API and listing hooks it needs.

## Summary

Reviewed the full diff `master...b7a240dea189cde7fe8d3cf83271c3833ef5d424` against the goal, scope, `architecture.md` ("Conversations and sync"), and every Done When line, and independently ran the checks:

- **Code & docs inspection:** Verified `TalkMessage.about`, `subjectOf`, `readMessage` forward-compatibility for unknown future subject kinds, and `createSubjectReader` in `app/src/talk/records.ts`; `topicsOn` / `openTopicsOn` and `messageSubjectLines` in `app/src/talk/scope.ts`; `turnContext` in `app/src/talk/turn-context.ts`; `ownSubject`, `samePacket`, `sameSubject`, `joinedContext`, `history`, `take`, `recover`, `add`, and `nextTurn` in `app/src/talk/talk.ts`; per-message contexts and joined message contexts in `app/src/agent/runner.ts`, `records.ts`, and `conversation.ts`; the `pending.first` renumbering fix in `app/src/sync/combine/talk.ts`; the four UI listing call sites (`topics.tsx`, `anchored-talk.tsx`, `gloss.tsx`) and `AppTalk.subjects` in `app/src/app/talk.ts`; and `docs/rebuild/talk-pages.md` (which documents the feature and no longer claims the Worker checks scopes).
- **Automated suite & build:** Ran `cd app && bun run check && bun run build` — `tsc --noEmit`, `biome check` (766 files), 5,941 tests across 247 files (0 failures), and production build all passed.
- **Sync trials:** Ran `bun run check:sync` (passed), plus `bun scripts/sync-builds-trial.ts` against both cached older builds after verifying their sources match `git show e8e2010b:app/src/talk/talk.ts` and `git show c84bbb1a:app/src/talk/talk.ts` (and that `c84bbb1a` predates `agent/conversation.ts`). Both trials passed end to end, including a world discussion with messages about a chapter and the Scratchpad, both answered and stopped, resumed on the older build with the right subject in the model request, and preserving all `about` kinds afterwards.
- **Combine sweeps:** Ran `bun scripts/trial-sweep.ts` with deletions across 1,000 `rule` seeds (100 steps), 100 `memory` seeds (80 steps), and 20 `IndexedDB` seeds (60 steps) — 0 failures.

## Finding 1: Useful: `ownSubject` accepts a passage `about` with a blank quote, which misreports its active scene as in Trash

Recommendation: defer

In `app/src/talk/talk.ts`, `ownSubject` validates `about` with `topicScopeShapeProblem(about, topicVersion(about))`, which checks `typeof value.quote === "string"` but does not reject empty or whitespace-only quotes (unlike `topicScopeProblem` in `app/src/talk/scope.ts`, which `start` uses for `spec.scope`). If a caller passes a passage `about` whose `quote` is blank, `ownSubject` accepts and stores it, and `turnContext` → `subjectNow` sees `topicScopeProblem(activeStory(story), scope) !== undefined` and falls through to `goneLine(story, scope)`, which finds the scene active and tells the model that the scene is in Trash.

Normal UI selection (`selectedPassage`) already prevents blank quotes, so this will not occur through the current selection path, and it does not block merging. Adding a `quote.trim() === ""` check in `ownSubject` (matching `scratchpadScopeProblem` for empty excerpts) would make passage validation consistent before `worldcrafter-f31n` wires up callers.
