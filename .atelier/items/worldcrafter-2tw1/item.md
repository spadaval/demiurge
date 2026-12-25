---
schema: atelier.item
schema_version: 3
id: worldcrafter-2tw1
title: Run the co-author on pi-durable, with its conversations kept in the world
status: building
mission: worldcrafter-9t1b
labels: []
priority: high
blocked_by:
- worldcrafter-ref9
implementers:
- thread:delegated-task:command%3Amcp%3A40866210-54b1-4b01-8435-57570b77d9c4%3Adelegate-task%3A1dee44f3-268a-466f-a589-945f81c86897
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T18:34:02.330Z
---

## Goal

One conversation with the co-author runs on `pi-durable`, with the seven tools it has now, and is kept in the world. This is the mission's walking skeleton: it proves the wiring before any new page is built. Discussions run on it, and look as they do now.

It owes the mission criteria 5 and 6, and the module that alone imports `pi-durable` (decision 2). If the store can't be kept in the world's own storage, decision 2 has the fallback. Find that out first, before replacing anything, and write what you find in the Report.

## Ready for review

- [ ] Discussions run on `pi-durable`, pinned to an exact version and imported by one module. The loop in `runner.ts` that they used is gone. Process, the bookkeeping review and drafting go on working.
- [ ] A scripted conversation several times longer than the model's window goes on after compaction, and the writer still sees every message of it. The co-author's own later answers show that it kept what the summary says.
- [ ] A page closed in the middle of a turn, during a model call and during an edit, comes back to a turn that can be finished. No edit is made twice, and none is lost. A script counts as one edit.
- [ ] A message the writer sends during a turn reaches the co-author in that turn.
- [ ] An edit and the record of the step that made it are still saved together, and one Undo still takes back all a message led to.
- [ ] Moving something to Trash, by the co-author or by the writer, no longer ends or blocks a conversation (decision 8). Tests cover:
  - removing a person and putting their scenes right, in one turn;
  - a message after the writer moved something to Trash between turns, which says so;
  - a message in a conversation whose own subject is in Trash, and in one whose passage was rewritten.
- [ ] `approveMutations` is gone.
- [ ] Discussions from before open whole and can be gone on with, those with calls to the old tools included.
- [ ] Sessions that today's build put on the server still open, and what the new build puts there does today's build no harm: it goes on syncing, and shows the conversation or says why it can't show the request. This is tried with today's build itself, `c84bbb1a`, also while a turn is unfinished.
- [ ] A step sends only what is new. `bun run measure:requests` is run for a conversation several times longer than the window, and the figures in `docs/rebuild/sync.md` are brought up to date.
- [ ] `bun run check:sync` starts a conversation in one profile, reads it whole in the other, and goes on with it there.
- [ ] The Report says whether the Worker or the database has to change, how much the download grows, and what was not shown.
- [ ] `cd app && bun run check`, `bun run build`, `bun run check:undo` and `bun run check:script` pass.

## Scope

In: the agent, its storage, compaction, a message sent during a turn, recovery after a crash, and earlier discussions carried over. It brings `docs/rebuild/story-agent.md`, `sync.md` and `talk-pages.md` up to date. Out: new pages, what a message is about (worldcrafter-9gxz), Process, and the bookkeeping review.

A change to the Worker or a migration has to be in place before `master` is pushed. If one is needed, say so when you submit, and don't apply it.
