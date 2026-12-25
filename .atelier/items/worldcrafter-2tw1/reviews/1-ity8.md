---
schema: atelier.review
schema_version: 3
round: 1
commit: c9677e7508d5925d054cbd42dda94bc6c4f3320f
reviewers:
- thread:delegated-task:command%3Amcp%3A1e210583-99a3-4b8a-b7b6-408931242890%3Adelegate-task%3Ac4ffce29-82f5-45e3-aeb0-ee3adb1266e6
model: null
verdict: changes
created_at: 2026-12-25T04:26:59.103Z
---

## Summary

Reviewed the full diff `master...c9677e7508d5` (59 files) against the item's Goal, Done when lines, Mission Decisions 2, 3, 5 and 8, `architecture.md`, and the updated `docs/rebuild/story-agent.md`, `docs/rebuild/sync.md`, and `docs/rebuild/talk-pages.md`.

Verified:
- `cd app && bun run check` passes (`tsc --noEmit`, Biome over 764 files with `noRestrictedImports` enforcing single-module import of `@earendil-works/pi-durable` pinned at `1.11.0`, and 5,918 tests across 246 files).
- `cd app && bun run build` passes (`durable` chunk is 82.51 kB gzipped and dynamically imported on demand).
- `bun run check:undo`, `bun run check:script`, `bun run check:sync`, and `bun scripts/sync-builds-trial.ts node_modules/.cache/today/app/dist` (against `c84bbb1a`) all pass in headless Chrome.
- Verified `approveMutations` is gone from the codebase, `pi-durable`'s storage conformance suite runs in memory, IndexedDB, and reopened after every commit, `sync/combine/` and the Worker/D1 migrations are untouched, and `c84bbb1a`'s `readTopic` and `bodies.ts` compatibility contracts match the wire format (`BODY_FORMAT = 2` for pieces, additive `pending.first`).
- Probed mid-turn message joining, abort/reconciliation, and reload recovery directly against `createTalk`, reproducing the two `Important` findings below.
- Could not check: live LLM summarization/steering quality, real phone/live-site runs (all noted in the Report as untried), and re-running `bun run measure:requests` end-to-end (reviewed `measure-requests.ts` and verified the updated figures in `docs/rebuild/sync.md` are consistent with it).

### Size and Verdict

- **Complexity:** high — introduces `pi-durable` and its world-storage adapter, replaces `runner.ts`'s loop, adds an incremental piece-based session format with delta-encoded requests and migration from whole sessions, adds mid-turn message joining, and updates Trash handling across agent, talk, sync, and UI.
- **Value:** high — this is the walking skeleton for mission `worldcrafter-9t1b`, directly delivering success criteria 5 and 6 (compaction, crash recovery, incremental sync, cross-build compatibility, and Trash-tolerant discussions).
- **Risk of merging it:** high — silent loss of a writer's mid-turn message or a broken session/recovery/sync contract would affect live discussions across reloads and devices.

The value is worth the complexity and risk, and the architecture (local-only `pi-durable` commits in the world store, piece-based syncable records, and `c84bbb1a` wire compatibility) is sound. Requesting changes for two reproduced bugs in mid-turn message tracking and cancellation reconciliation before merge.

## Finding 1: Important: Stopping a turn after a no-tool-call answer while an added message is waiting causes `load`/`resume` to drop the added message and mark the turn answered

Recommendation: fix now

In `app/src/talk/talk.ts` (`hasAnswer`, lines 217–224; `addedSince`, lines 196–204; `recordAnswer`, lines 601–677) and `app/src/agent/runner.ts` (`go`, lines 1212–1223):

Suppose the writer asks a question (`"Who goes?"`) and adds a message (`"Not Mara."`) while Step 1 is in flight. Step 1 returns a plain answer (`"Mara."`, no tool calls). If the writer clicks Stop right after Step 1 finishes (before Step 2 runs, or racing with `end.kind === "answered"` at `runner.ts:1212`):

1. `runner.ts` ends the cancelled run with `session.next = "user"` (or, if `end.kind === "answered"` races with `signal?.aborted` and `said().length > all.length` at line 1212, falls into `case "answered"` and returns `status: "done"`).
2. `topic.pending` stays set (offering "Try again"), while `busy.join` has already appended `"Not Mara."` (with its `messageId`) to `session.runs.at(-1).joined`.
3. When the writer then clicks "Try again" (`talk.resume`) or reloads (`talk.load`), `reconcile` → `recordAnswer` checks:
   - `session.next !== "user"` → `false`,
   - `hasAnswer(session, steps)` → `true` (Step 1 has `response.ok === true` and `toolCalls.length === 0`; `hasAnswer` never checks whether Step 1 actually saw all `joined` messages),
   - `addedSince(stored.value, session)` → `false` (because `answeredMessage(session)` reads `run.joined.at(-1).messageId`, which already equals `pending.messageId`).
4. `recordAnswer` attaches Step 1 (`"Mara."`) as the final answer to both messages and deletes `topic.pending`, so `"Not Mara."` is never sent to the model.

Reproduced directly against `createTalk`: started `"Who goes?"`, called `add("t", "Not Mara.")` during Step 1, aborted on Step 1's `step` event (`status: "cancelled"`, `pending: true`), then called `resume("t")`. `resume` made 0 additional model calls (`totalRequests: 1`), cleared `pending`, and recorded `["human: Who goes?", "human: Not Mara.", "model: Mara."]`.

Fix:
- Make `hasAnswer` verify that the final step actually included all joined messages on the session (`(last.joined ?? 0) >= totalJoined(session)`), so a pre-join step cannot be reconciled as answering a later joined message.
- At `runner.ts:1212`, if `end.kind === "answered"` and `said().length > all.length` while `signal?.aborted`, treat the run as cancelled (`"stopped"`) rather than `"done"`.
- Add a regression test in `app/src/talk/turn.test.ts` covering Stop after a no-tool-call answer with a joined message waiting, followed by `load` and `resume`, verifying `"Not Mara."` is sent and answered.

## Finding 2: Important: `sentJoined` matches joined messages by text across the whole conversation, so repeating an added message's wording can drop it on reload or state rebuild

Recommendation: fix now

In `app/src/agent/runner.ts` (`sentJoined`, lines 1317–1331):

```ts
function sentJoined(
  session: AgentSession,
  before: number,
  messages: readonly ChatMessage[],
): number {
  const sent = new Set(
    messages.flatMap((each) => (each.role === "user" ? [each.content] : [])),
  );
  return allJoined(session).reduce(
    (last, message, index) =>
      sent.has(textIn(joinedMessage(message)))
        ? Math.max(last, index + 1)
        : last,
    before,
  );
}
```

Because `sent` is a `Set` of every user message in `messages`, if the writer adds a message during a turn whose wording matches any earlier joined message still in the context window (such as `"Keep it short."`, `"Check Ivo too."`, or `"Yes."`), `sent.has(...)` is already true when an in-flight model call finishes before seeing the new message. `sentJoined` then falsely advances `step.joined` to cover the unsent message and sets `session.next = "user"`.

If the page closes right after that step is saved (before `pi-durable` commits the assistant entry), reopening runs `recordAnswer`, sees `session.next === "user"` and `addedSince === false`, clears `pending`, and permanently records the pre-join answer without ever sending the new message. The same loss occurs if `<session>/state/*` is rebuilt from pieces, because `messagesAfter` skips joined messages `<= last.joined`.

Reproduced directly against `createTalk`: Turn 1 added `"Keep it short."` and finished; Turn 2 added `"Keep it short."` during Step 3 and closed the page right after Step 3 saved. On reopen, `load("t")` cleared `pending` and recorded Step 3's answer (which never saw Turn 2's `"Keep it short."`) with `totalRequests: 3`.

Fix: determine how many joined messages after `before` are actually present in `messages` without matching earlier copies (for instance, by checking only the messages added after the previous step's messages or by passing the included `joined/<n>` IDs from `durable.ts`), and add a regression test in `app/src/talk/turn.test.ts` with repeated joined wording.

## Finding 3: Useful: `fitting` in `runner.ts` drops tool-call arguments if a single assistant tool-call message exceeds `room` during compaction

Recommendation: defer

In `app/src/agent/runner.ts` (`fitting`, lines 1359–1382), when a single message alone exceeds `room`, line 1371 reads `const content = textIn(only)` (`only.content ?? ""`) and slices it. If `only` is an `assistant` message with `content: null` and large `tool_calls` (whose size comes from `transcript([only])`), `content` is `""`, so `fitting` replaces it with `"\n[…]\n"` instead of slicing `transcript([only])`. Rare in normal use because a single tool-call message would have to exceed the model's full available room, so safe to defer.

## Finding 4: Useful: Closing the page right after a no-tool-call answer is saved with a joined message waiting can concatenate the superseded answer with the retry's answer

Recommendation: defer

In `app/src/agent/runner.ts` (`ask`, lines 859–869), when the page closes after `add(step)` saves a final no-tool-call step and before `pi-durable` commits it, and a joined message was waiting, `ask` rightly avoids reusing `last` (because `stepCalls(last).length === 0` and `since.length > 0`) and asks the model again with both messages. However, Step 1 remains in `steps` for that run, so `runText(steps)` in `app/src/talk/talk.ts` concatenates Step 1's text (which Step 2 never saw) with Step 2's fresh answer. Narrow crash window and non-destructive, so safe to defer.
