---
schema: atelier.review
schema_version: 3
round: 2
commit: 0455f9e986ea9e70e8008678eadc50f9dd54e792
reviewers:
- thread:delegated-task:command%3Amcp%3Ad86d3a1f-c5e6-474b-8ad1-a35e9bcc5301%3Adelegate-task%3Afb237f8d-a085-410d-8fbd-256c78d7253c
model: null
verdict: approve
created_at: 2026-12-21T09:28:12.180Z
---

## Summary

Read `AGENTS.md`, `worldcrafter-6fs0/item.md` (including its Report and First review follow-up), round 1 review `1-vvpz.md`, mission `worldcrafter-ygt7`, `decisions.md` (sections 2 and 4), `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/talk-pages.md`. Inspected both the round 1 follow-up (`a61022eedb12...b0d1542133f5`) and the full branch diff (`master...0455f9e986ea9e70e8008678eadc50f9dd54e792`) across all 29 files, plus surrounding code in `app/src/agent/`, `app/src/talk/`, `app/src/app/`, `app/src/storage/`, `app/src/history/`, `app/src/sync/`, `app/src/worker/`, and `app/src/story/`. Independently reran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/`: `tsc --noEmit`, Biome across 404 files, and all 3,094 tests across 142 files passed with 0 failures.

Verified:
- Round 1 findings (`1-vvpz.1`, `1-vvpz.2`) and both deferred suggestions (`1-vvpz.3`, `1-vvpz.4`) are fixed and covered by targeted tests.
- `app/src/storage/discussion-version.ts` validates supplied scopes for both v1/unversioned and v2 `topic` and `session` records (including `pending.context.packet.scope` and `runs[].context.scope`) while keeping opaque historical rows without `scope` or `version` readable; both `checkStoredRecord` (JSON import, Git `readWorld`, device sync pull) and `checkRecordKey` (Worker sync push) enforce it (`app/src/storage/discussion-version.test.ts`).
- `app/src/talk/records.ts` validates `pending.context.packet.scope` with `agentScopeProblem` so passage topics require an `AgentScope` (e.g. `scene`) in their pending packet (`app/src/talk/talk.test.ts`).
- `app/src/agent/context.ts` shares `sceneProse` across scene and chapter contexts so empty and whitespace-only linked scene documents match planned scenes (`"(not written yet)"`), includes full active linked article prose for all four families (person, organisation/group, object, entity) resolving folded aliases, preserves chapter IDs, planning fields and active telling order, and excludes Trash, unassigned prose, other chapters, and Scratchpad links (`app/src/talk/writing.test.ts`).
- `app/src/app/talk.ts` runs `prepareMessage` inside `turn`'s `running` lock for both first questions and follow-ups, clearing only the submitted question before refreshing a preview, surfacing refresh errors even after closing a failed Context slip, keeping new typing in the composer during held reads, restoring failed questions above new typing, and retaining authored request edits (`app/src/app/topics.app.test.tsx`, `app/src/app/anchored-talk.app.test.tsx`).
- Anchored chapter Talk launch, composer focus, scope links, read-only access, unsaved prose flush and failed-save refusal, profile-prompt isolation, mixed v1/v2 logs, conditional World v6 export preserving v3/v4/v5, JSON v1–v6 parsing, explicit Git v3–v6 manifests retaining v5 Trash, downgraded wrapper/manifest refusal, and IndexedDB v8 writer protection through v9 upgrade (`app/src/app/world-startup.test.ts`).

Could not check: real Chromium layout/focus/narrow widths (handled separately by the lead), physical phones, Safari, deployed service workers, live model providers, or live cross-device sync.

## Finding 1: Important: discussionVersionProblem lets v1 topics and sessions carry unsupported or malformed scopes across JSON, Git and both sync validators
Recommendation: fix now
Was: 1-vvpz.1
Response: fixed in b0d1542133f5eacb1b62a34000f426716ddca912
Now: fixed

Verified in `app/src/storage/discussion-version.ts` and `app/src/storage/discussion-version.test.ts`. `discussionVersionProblem` now defaults `version` to `1` and validates `data.scope` whenever either `data.scope` or `data.version` is supplied (as well as `pending.context.packet.scope` and `runs[].context.scope` against `version`), rejecting malformed, future, and v1/unversioned chapter scopes across `checkStoredRecord`, `checkRecordKey`, and `parseWorldFile` while retaining legacy opaque payloads without `scope` or `version`.

## Finding 2: Important: Follow-up Send silently fails without an error banner after a failed Context preview is closed
Recommendation: fix now
Was: 1-vvpz.2
Response: fixed in b0d1542133f5eacb1b62a34000f426716ddca912
Now: fixed

Verified in `app/src/app/talk.ts` and `app/src/app/topics.app.test.tsx`. `send` and `start` now share `prepareMessage` inside `turn`'s lock, clearing only the submitted question before `loadNext`, returning an error that `turn` surfaces in `errors` even when a failed Context slip was closed, restoring the question above any new typing on failure, preserving request edits, and keeping typing made during a held refresh out of the sent message.
