---
schema: atelier.review
schema_version: 3
round: 1
commit: a61022eedb12134d0b54ae0983e20347111ab48a
reviewers:
- thread:delegated-task:command%3Amcp%3Aa66da4ac-5efc-41f2-8965-615d9a24907b%3Adelegate-task%3A282115e0-3d1d-431b-9d52-531be0cb1624
model: null
verdict: changes
created_at: 2026-12-21T09:16:34.435Z
---

## Summary

Read `AGENTS.md`, `worldcrafter-6fs0/item.md` and its Report, mission `worldcrafter-ygt7`, `decisions.md` (sections 2 and 4), `PRODUCT.md`, `DESIGN.md` and `docs/rebuild/talk-pages.md`. Inspected `git diff master...a61022eedb12134d0b54ae0983e20347111ab48a` across all 26 changed files and traced surrounding code in `app/src/agent/`, `app/src/talk/`, `app/src/app/`, `app/src/storage/`, `app/src/history/`, `app/src/sync/`, `app/src/worker/` and `app/src/story/`. Independently reran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app/` (`tsc --noEmit`, Biome across 404 files, and 3,087 passing tests across 142 files; 0 failures).

Verified:
- Full active linked article prose for all four families (person, group/organisation, object, entity), folded alias resolution, unlinked/missing/invalid markers and Scratchpad link refusal (`app/src/agent/context.ts`, `app/src/talk/writing.test.ts`).
- Durable chapter IDs (including URL punctuation/Unicode and repeated titles), planning fields, active planned and written scenes in saved telling order, exclusion of other chapters/unassigned prose/Trash/Scratchpad, anchored chapter Talk launch, composer focus, scope links and read-only access (`app/src/agent/context.ts`, `app/src/talk/scope.ts`, `app/src/app/anchored-talk.tsx`, `app/src/app/topics.tsx`, `app/src/app/anchored-talk.app.test.tsx`).
- Wrong-subject packet refusal before storing a question, profile-prompt isolation, ordinary discussion tool policy and unchanged first-question/rename/retry paths (`app/src/talk/talk.ts`, `app/src/talk/writing.test.ts`).
- Mixed v1/v2 topic and session logs with v1 steps/messages, conditional World v6 export preserving v3/v4/v5, JSON v1–v6 parsing, explicit Git v3–v6 manifest support retaining v5 Trash, downgraded wrapper/manifest refusal, and IndexedDB v8 writer protection through v9 upgrade (`app/src/storage/world-file.ts`, `app/src/history/git.ts`, `app/src/storage/indexeddb.ts`, `app/src/storage/discussion-version.test.ts`, `app/src/app/world-startup.test.ts`).

Could not check: real Chromium layout/focus/narrow widths, physical phone behavior, live model providers or cross-device sync (left to the lead per scope/limits).

## Size

- **Complexity:** high — introduces a cross-layer v1/v2 discussion scope contract spanning context assembly, Talk/AppTalk flush lifecycle, World JSON v6, Git manifests, device/Worker sync validation and IndexedDB v9.
- **Value:** high — the mission outcome needs articles and chapters to be discussed directly with their active writing without copying text into questions.
- **Risk of merging it:** high — storage and sync boundary validation bugs can admit malformed or future-version scope records across peers, and a silent Send failure after a failed preview strands writers on follow-up replies.

The value justifies the scope and version boundary; two targeted bugs in the new validation and follow-up Send paths need fixes before merge.

## Finding 1: Important: discussionVersionProblem lets v1 topics and sessions carry unsupported or malformed scopes across JSON, Git and both sync validators

Recommendation: fix now

In `app/src/storage/discussion-version.ts` (`discussionVersionProblem`, lines 31–65), `scopeProblem(data.scope)` is only called inside `if (data.version === 2 || needsDiscussionV6(kind, data))`. Because `needsDiscussionV6` only checks for `data.version === 2` or `scope.kind === "chapter"`, any `topic` or `session` record with `version: 1` (or omitted `version`) and a non-chapter invalid or unsupported scope — for example `{ version: 1, scope: { kind: "scratchpad", quote: "private" } }`, `{ version: 1, scope: { kind: "future" } }`, or `{ version: 1, scope: { kind: "scene" } }` — skips `scopeProblem(data.scope)` and returns `undefined`.

As a result, those bad scope/version combinations pass both `checkStoredRecord` (JSON import, Git `readWorld`, device sync pull) and `checkRecordKey` (Worker sync push), and even pass inside a v3–v5 World file. The Report and `decisions.md` claim that device and Worker validation reject bad scope/version combinations, and `app/src/storage/discussion-version.test.ts` (lines 290–301) tested `{ scope: { kind: "scratchpad", quote: "private" } }` only by spreading `record.data` whose `version` was `2`, so the `version: 1` bypass was not caught.

Validate `data.scope` whenever `data.scope !== undefined` (using `data.version ?? 1` so legacy scopeless test payloads like `world-file.test.ts`'s `{ title, status }` still pass), and cover `version: 1` with unsupported/malformed scopes in `discussion-version.test.ts` for both `checkStoredRecord` and `checkRecordKey`.

## Finding 2: Important: Follow-up Send silently fails without an error banner after a failed Context preview is closed

Recommendation: fix now

In `app/src/app/talk.ts` (`send`, lines 715–725), the new refresh check runs before `turn(...)`:

```ts
if (nextTurns.get().has(id) && !(await loadNext(id))) return false;
```

In `loadNext` (lines 307–316), a failure only writes to `errors` when `nextTurns.get().get(id)?.kind === "ready"`; otherwise it stores `{ kind: "problem", message }` in `nextTurns` and leaves `errors` unset.

In normal use on an existing topic (turn 2+):
1. An open prose editor has an unsaved edit whose save is failing (or the subject/context read fails).
2. The writer opens **Context** preview (`showSlip(id, { kind: "next" })`). `loadNext(id)` fails and stores `{ kind: "problem", message }` in `nextTurns` without setting `errors`.
3. The writer closes the Context slip (`showSlip(id, null)`). `<NextSlip>` unmounts, while `nextTurns` retains `{ kind: "problem", message }`.
4. The writer types a follow-up question and clicks **Send**. `send()` hits line 719, `loadNext(id)` fails again, still does not set `errors` because `nextTurns` is `"problem"` rather than `"ready"`, and `send()` returns `false`.

With the slip closed and `errors` empty, clicking **Send** becomes a silent no-op with no feedback to the writer. Running `loadNext(id)` before `turn(...)` also leaves `running` unlocked during the asynchronous `beforeContext()` flush, unlike `start()` (lines 653–666), which wraps `loadNext` inside `turn(...)` and returns an error that always surfaces in `<TopicError>`.

Move the follow-up `loadNext(id)` check inside `turn(...)` (matching `start()`) or ensure a failed `loadNext(id)` during `send()` always surfaces its error in `errors`, and add an app test covering a failed follow-up Send after closing a failed Context preview.

## Finding 3: Useful: Empty newly-created scene documents render a blank chapter prose section instead of "(not written yet)"

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in b0d1542 and verified by 2-wpv6. Chapter and scene context now share the unwritten label for empty and whitespace-only prose

In `app/src/agent/context.ts` (lines 207–214), chapter prose falls back using nullish coalescing:

```ts
prose.notRead.find((p) => p.scene === scene.id)?.message ??
  prose.prose.find((p) => p.scene === scene.id)?.text ??
  "(not written yet)",
```

When a chapter contains a scene created by **New scene** or **Start writing** (whose document holds an empty paragraph), `projectProse` returns `text: ""`, so `"" ?? "(not written yet)"` emits an empty line instead of `"(not written yet)"`, unlike `sceneSections` (lines 296–298) and `articleProse` (line 407). Checking `text.trim() === ""` (and trimming trailing whitespace as `sceneSections` does) would make blank linked scenes consistent with planned scenes.

## Finding 4: Useful: readTopic validates pending.context.packet.scope as a TopicScope instead of an AgentScope

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in b0d1542 and verified by 2-wpv6. Pending packets use agentScopeProblem. A passage topic carries a scene packet

In `app/src/talk/records.ts` (line 326), `readTopic` checks `p.context.packet.scope` with `topicScopeShapeProblem(p.context.packet.scope, data.version)`, which accepts `{ kind: "passage", ... }`. `ContextPacket["scope"]` is an `AgentScope` (never `"passage"`), and `app/src/storage/discussion-version.ts` (line 52) validates the same field with `agentScopeProblem`. Using `agentScopeProblem` in `readTopic` would keep both validators aligned on the packet contract.
