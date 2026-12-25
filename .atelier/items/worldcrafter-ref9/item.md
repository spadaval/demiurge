---
schema: atelier.item
schema_version: 3
id: worldcrafter-ref9
title: Give the story agent six tools and a script to call them, instead of 111, so one call can write a whole set of records
status: open
mission: worldcrafter-9t1b
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T18:34:01.538Z
---

## Goal

The story agent can put a whole set of connected records into the world in one call, and is no longer handed 111 tool definitions to do it. Decision 1 of the mission has the reasons and the first draft.

The planner has built it on the branch `draft/six-tools`, which nobody has reviewed. The item starts from that code, and its review covers all of it.

## Ready for review

- [ ] The story agent behind Discussions is offered exactly `search`, `read`, `write`, `editProse`, `remove`, `check` and `run`. The definitions together are under 6,500 tokens by the app's own estimate, by which the old ones were 26,279, and the report says how many.
- [ ] One `write` creates and changes records of every kind the draft names, in any order, with records that point at each other. It lands as one history change or not at all, together with the session's log of the call.
- [ ] A field left out of `write` stays as it is. A list that is given replaces the list, and the answer says what that dropped.
- [ ] Asked to write a new scene, the agent can make it and write its prose in one turn, and one Undo takes back both. `editProse` starts a text where there is none, still quoting the words that ask for it.
- [ ] `run` runs a script that calls the other six, and gives back what the script returned or printed with one report of everything it changed. What `read` gives a script can be changed and given back to `write`: a test writes back every record of a full world and nothing changes.
- [ ] All a script did lands as one change with one Undo, prose under an open editor included. A script that throws, is stopped, or runs past its time saves nothing. A change the writer made while it ran is kept, and the script runs again on it.
- [ ] A new check in the built app, listed in `AGENTS.md`, tries to reach the network, the app's storage and the page from a script and fails at each. It stops an endless loop while the page goes on answering.
- [ ] A refusal says which record and field is wrong and what would be right, in words a model can act on.
- [ ] `write` answers with what changed, the contradictions it added and the prose it may have made stale, once for the whole set.
- [ ] Every command the old tools gave is reachable, or listed with a reason in `docs/rebuild/story-agent.md`. A test keeps that list complete.
- [ ] The agent's prompt teaches the new tools and no old name is left in it.
- [ ] A saved session with calls to the old tools still opens, and can carry on.
- [ ] Real models that Sumeet uses each turn at least three Scratchpad pages into records. The same pages are also done with `run` and compared. The report gives rounds, refused calls and mistakes, and what changed in the tools because of them. Until he names his models, Claude models stand in, and the report says that his own are not shown. The models are the ones his Agent role is set to, or that he names. If one large `write` proves too hard by the bar in decision 1, it is split by kind of record.
- [ ] `cd app && bun run check` passes.

## Scope

In: the tools, their prompt and what runs them in `runner.ts`. Out: Process and the bookkeeping review, which keep today's tools until worldcrafter-qltf; how a turn looks; and the kinds of record a world has.
