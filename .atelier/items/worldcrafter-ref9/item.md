---
schema: atelier.item
schema_version: 3
id: worldcrafter-ref9
title: Give the story agent six tools instead of 111, so one call can write a whole set of records
status: building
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

- [ ] The story agent behind Discussions is offered exactly `search`, `read`, `write`, `editProse`, `remove` and `check`. The definitions together are under 6,000 tokens by the app's own estimate, by which the old ones were 26,279, and the report says how many.
- [ ] One `write` creates and changes records of every kind the draft names, in any order, with records that point at each other. It lands as one history change or not at all, together with the session's log of the call.
- [ ] A field left out of `write` stays as it is. A list that is given replaces the list, and the answer says what that dropped.
- [ ] Asked to write a new scene, the agent can make it and write its prose in one turn, and one Undo takes back both. `editProse` starts a text where there is none, still quoting the words that ask for it.
- [ ] A refusal says which record and field is wrong and what would be right, in words a model can act on.
- [ ] `write` answers with what changed, the contradictions it added and the prose it may have made stale, once for the whole set.
- [ ] Every command the old tools gave is reachable, or listed with a reason in `docs/rebuild/story-agent.md`. A test keeps that list complete.
- [ ] The agent's prompt teaches the new tools and no old name is left in it.
- [ ] A saved session with calls to the old tools still opens, and can carry on.
- [ ] Claude models each turn at least three Scratchpad pages into records. The report gives rounds, refused calls and mistakes, and what changed in the tools because of them. Criterion 3 of the mission asks for the models Sumeet uses. He hasn't named them, so the report says that they are not shown, and the criterion stays open for the lead. If one large `write` proves too hard by the bar in decision 1, it is split by kind of record.
- [ ] `cd app && bun run check` passes.

## Scope

In: the tools, their prompt and what runs them in `runner.ts`. Out: scripts, which are worldcrafter-saek; Process and the bookkeeping review, which keep today's tools until worldcrafter-qltf; how a turn looks; and the kinds of record a world has.
