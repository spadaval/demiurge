---
schema: atelier.item
schema_version: 3
id: worldcrafter-ref9
title: Give the story agent six tools instead of 111, so one call can write a whole set of records
status: approved
mission: worldcrafter-9t1b
labels: []
priority: high
blocked_by: []
implementers:
- c932b11b-bcb7-4e7a-bc88-f7e897f0783c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T18:34:01.538Z
---

## Goal

The story agent can put a whole set of connected records into the world in one call, and is no longer handed 111 tool definitions to do it. Decision 1 of the mission has the reasons and the first draft.

The planner has built it on the branch `draft/six-tools`, which nobody has reviewed. The item starts from that code, and its review covers all of it.

## Ready for review

- [x] The story agent behind Discussions is offered exactly `search`, `read`, `write`, `editProse`, `remove` and `check`. The definitions together are under 6,000 tokens by the app's own estimate, by which the old ones were 26,279, and the report says how many.
- [x] One `write` creates and changes records of every kind the draft names, in any order, with records that point at each other. It lands as one history change or not at all, together with the session's log of the call.
- [x] A field left out of `write` stays as it is. A list that is given replaces the list, and the answer says what that dropped.
- [x] Asked to write a new scene, the agent can make it and write its prose in one turn, and one Undo takes back both. `editProse` starts a text where there is none, still quoting the words that ask for it.
- [x] A refusal says which record and field is wrong and what would be right, in words a model can act on.
- [x] `write` answers with what changed, the contradictions it added and the prose it may have made stale, once for the whole set.
- [x] Every command the old tools gave is reachable, or listed with a reason in `docs/rebuild/story-agent.md`. A test keeps that list complete.
- [x] The agent's prompt teaches the new tools and no old name is left in it.
- [x] A saved session with calls to the old tools still opens, and can carry on.
- [x] Claude models each turn at least three Scratchpad pages into records. The report gives rounds, refused calls and mistakes, and what changed in the tools because of them. Criterion 3 of the mission asks for the models Sumeet uses. He hasn't named them, so the report says that they are not shown, and the criterion stays open for the lead. If one large `write` proves too hard by the bar in decision 1, it is split by kind of record.
- [x] `cd app && bun run check` passes.

## Scope

In: the tools, their prompt and what runs them in `runner.ts`. Out: scripts, which are worldcrafter-saek; Process and the bookkeeping review, which keep today's tools until worldcrafter-qltf; how a turn looks; and the kinds of record a world has.

## Report

One call can now write a whole set of connected records, and the definitions sent with every request went from 26,279 tokens to 5,945. `prompt.test.ts` holds them under 6,000.

`app/src/story/write.ts` works out story commands from what the records should say, and `executeStoryPlan` saves them in one transaction with the session's log. So undo, history and the stale-text report go on as before.

**Trials.** Four pages of a real world of Sumeet's, from an empty world: three Scratchpad pages into records, then one new scene with its prose. The models were subagents calling the tools from a shell.

| | Calls | Refused | Events made |
|---|---|---|---|
| Opus 5.6 | 15 | 0 | 55 |
| Haiku 5.5, first | 15 | 2 | 42 |
| Haiku 5.5, after the changes below | 12 | 3 | 50 |

One large `write` stays: no page had more than two refused calls, and the bar in decision 1 is more than three on two pages.

What the models got wrong, and what changed for it:

- Years in an era of the world's own were refused 28 times in one call. The date help and the refusal now say how to write one, and a mistake made many times is explained once.
- Haiku rewrote a summary and lost a fact quietly. The answer now gives back text that was written over.
- A sentence was put where a ref goes. The refusal now says to write it as a record of its own.
- Rewriting an article's summary never flagged stale text, with the old tools either. It does now.
- An AI character confused every model, so `kind` now says that a person is any being that acts.

**Not shown:**

- Sumeet's own models. He hasn't named them, so the mission's criterion 3 stays open.
- The last wording change (`49ea1700`: AI as a person, the message about replaced text) came after the last trial.
- Haiku still made up a few candidate answers for open questions, and left two remarks of its own in records.
- `services.ts` refuses to start an article's text while the writer has an unsaved first draft of it. That glue has no test.

`bun run check:fast`, `bun run build` and `bun run check:undo` pass on this branch with `master` at `a1cf6326` merged in.

### Responses

- 1-8qak.1: fixed in e33e9737b07d168a54bd98c2fa407ed7acc35f8d
- 1-8qak.3: fixed in 55c82b6c55f72aee9c1a5536cd798bf8c3c5da18
- 1-8qak.2: fixed in e33e9737b07d168a54bd98c2fa407ed7acc35f8d
