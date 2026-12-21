---
schema: atelier.item
schema_version: 3
id: worldcrafter-a8dl
title: 'Save each agent edit and its result together across interruption'
status: in_review
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-11-23T04:13:38.387736223Z
---

## Goal

Taken from deferred finding worldcrafter-667u/1-z9kc.1, in .atelier/items/worldcrafter-667u/reviews/1-z9kc.md:

> Finding 1: A story edit and the step that records it are two writes
> Recommendation: defer
> `executeStoryToolCall` saves the bible inside `executeStoryCommand` (`tools.ts:1171`), then the runner appends the tool result and calls `saveSession` (`runner.ts:630-645`). Those are separate `storage.batch` calls. If the process stops between them, `session.next` is still `tools`, the call is still unanswered, and `resume` runs it again. `story-agent.md:31` and the Report say this; `story-agent.md:23` still says a crash resumes where the session was. Adds of an existing id refuse the retry; `moveScene` to the same index is idempotent. A later item can put the story writes and the agent records in one batch.

Also covers finding 2 of the same review (worldcrafter-667u/1-z9kc.2): the busy lock is a `Set` on one `createAgentRunner` instance, so two runners on the same adapter can run one session at once and the last write wins.

At 9564156, fail the log write after a rename. A newer writer rename disappears on resume. Close the gap for all mutation calls, including already approved ones.

## Done when

- [x] On memory and IndexedDB, interrupt before and after the batch. Store the story changes and answered session and step together. A failed batch leaves neither half. A missed acknowledgement and reopen cannot cause a second mutation or overwrite a newer writer edit.
- [x] Exercise two runners sharing an adapter across start, send, configure and resume. Refuse simultaneous ownership of the same session, release on every exit and allow unrelated sessions and ordinary edits during model calls.
- [x] Preserve query results, command validation, removal guards and rollback, previous logs, replay, cancellation and pause. A pre-change unanswered mutation with uncertain outcome needs explicit recovery without replaying it blindly.
- [x] Document interruption and recovery in docs/rebuild/story-agent.md.
- [x] Record execute mode for newly issued live calls. Preserve v1 session and step readers. Refuse stage mode and unknown modes on the live path. Keep an unmarked interrupted mutation inert even when its old stop reason is approval. Test explicit decline and an ordinary fresh call.
- [x] Keep ordinary logs at v1. Bind atomic provenance to the specific new step and its calls. A marker on another step or session must not enable a legacy mutation.
- [x] Run `bun run check` in app.

## Scope

Agent records, runner, story tools and writer transaction. Keep the existing command path. Exclude multi-device locking and the new proposal UI.

## Report

Resuming after a saved agent rename could replace a writer's later correction. The story store now includes the session and step in the same batch as the mutation. The runner announces the tool result after commit. Runners on one storage adapter share ownership by session ID. A waiting model leaves other sessions and manual edits free.

New live tool turns pair the v1 session and step with an execution ID. Recovery checks the calls and the answered prefix. Older unanswered mutations may already have committed, including those stopped for approval. Inspect the story and decline the outstanding calls through the runner API. The next fresh tool turn can proceed. The live runner refuses staged and unknown modes.

On memory and fake IndexedDB, interruption before commit left Ivo and zero tool answers. Missing the acknowledgement after commit left Suggested and one answer. A writer rename to Writer revision then survived resume. A separate IndexedDB trial made the final step uncloneable. Reopening showed that the earlier story and session writes had rolled back. Retry succeeded. Four synthetic pre-change backups covering both adapters and both interruption points refused automatic replay and kept the writer's edit.

The new tests also cover a mixed query and mutation turn, failed Trash removal with rollback, two runners, explicit decline and mismatched step or session data. See docs/rebuild/story-agent.md for recovery. The guarantee covers each local command. Multi-command approval, provider delivery, live sync and cross-device locking are outside this change. The tests used simulated model responses.

The final `bun run check` passed TypeScript, Biome and 2,575 tests across 133 files, including ten new interruption and session tests.
