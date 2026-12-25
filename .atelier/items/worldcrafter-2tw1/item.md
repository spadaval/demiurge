---
schema: atelier.item
schema_version: 3
id: worldcrafter-2tw1
title: Run the co-author on pi-durable, with its conversations kept in the world
status: open
mission: worldcrafter-9t1b
labels: []
priority: high
blocked_by:
- worldcrafter-ref9
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T18:34:02.330Z
---

## Goal

One conversation with the co-author runs on `pi-durable`, with the tools of worldcrafter-ref9, and is kept in the world. This is the mission's walking skeleton: it proves the wiring before any new page is built. Discussions run on it, and look as they do now.

It owes the mission criteria 5 and 6, and the module that alone imports `pi-durable` (decision 2). Session sync is live, so the new storage has to fit it (decision 3 and "Conversations and sync" in `architecture.md`):

- Sessions already on the server, from this device or another, still open.
- A device on today's build and one on the new build don't damage each other's conversations.
- A step sends what is new, not the whole conversation again. `bun run measure:requests` is run for one several times longer than the model's window, and the figures in `docs/rebuild/sync.md` are brought up to date.
- It settles how a message says what it is about (decision 4), in a shape today's build syncs without stopping. `architecture.md` says what that build refuses. worldcrafter-f31n needs it.
- The item says whether the Worker or the database has to change, since a migration is applied before `master` is pushed.

Today a turn in which the agent moves anything to Trash ends there, and its conversation can't go on, because the conversation may quote what was removed (`src/talk/retry.test.ts`). A co-author asked to "remove Mara and fix her scenes" can't finish. Decide what replaces that rule.

## Ready for review

The lead writes this list once worldcrafter-ref9 has landed.

## Scope

In: the agent, its storage, compaction, a message sent during a turn, recovery after a crash, and earlier discussions carried over. `approveMutations` goes (decision 5). It brings `docs/rebuild/story-agent.md`, `sync.md` and `talk-pages.md` up to date. Out: new pages, Process, and the bookkeeping review.
