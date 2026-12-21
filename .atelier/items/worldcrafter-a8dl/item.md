---
schema: atelier.item
schema_version: 3
id: worldcrafter-a8dl
title: 'Save each agent edit and its result together across interruption'
status: building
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

- [ ] On memory and IndexedDB, interrupt before and after the batch. Store the story changes and answered session and step together. A failed batch leaves neither half. A missed acknowledgement and reopen cannot cause a second mutation or overwrite a newer writer edit.
- [ ] Exercise two runners sharing an adapter across start, send, configure and resume. Refuse simultaneous ownership of the same session, release on every exit and allow unrelated sessions and ordinary edits during model calls.
- [ ] Preserve query results, command validation, removal guards and rollback, previous logs, replay, cancellation and pause. A pre-change unanswered mutation with uncertain outcome needs explicit recovery without replaying it blindly.
- [ ] Document interruption and recovery in docs/rebuild/story-agent.md.
- [ ] Record execute mode for newly issued live calls. Preserve v1 session and step readers. Refuse stage mode and unknown modes on the live path. Keep an unmarked interrupted mutation inert even when its old stop reason is approval. Test explicit decline and an ordinary fresh call.
- [ ] Keep ordinary logs at v1. Bind atomic provenance to the specific new step and its calls. A marker on another step or session must not enable a legacy mutation.
- [ ] Run `bun run check` in app.

## Scope

Agent records, runner, story tools and writer transaction. Keep the existing command path. Exclude multi-device locking and the new proposal UI.
