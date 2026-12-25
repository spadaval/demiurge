---
schema: atelier.item
schema_version: 3
id: worldcrafter-2tw1
title: Run the co-author on pi-durable, with its conversations kept in the world
status: changes_requested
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

- [x] Discussions run on `pi-durable`, pinned to an exact version and imported by one module. The loop in `runner.ts` that they used is gone. Process, the bookkeeping review and drafting go on working.
- [x] A scripted conversation several times longer than the model's window goes on after compaction, and the writer still sees every message of it. The co-author's own later answers show that it kept what the summary says.
- [x] A page closed in the middle of a turn, during a model call and during an edit, comes back to a turn that can be finished. No edit is made twice, and none is lost. A script counts as one edit.
- [x] A message the writer sends during a turn reaches the co-author in that turn.
- [x] An edit and the record of the step that made it are still saved together, and one Undo still takes back all a message led to.
- [x] Moving something to Trash, by the co-author or by the writer, no longer ends or blocks a conversation (decision 8). Tests cover:
  - removing a person and putting their scenes right, in one turn;
  - a message after the writer moved something to Trash between turns, which says so;
  - a message in a conversation whose own subject is in Trash, and in one whose passage was rewritten.
- [x] `approveMutations` is gone.
- [x] Discussions from before open whole and can be gone on with, those with calls to the old tools included.
- [x] Sessions that today's build put on the server still open, and what the new build puts there does today's build no harm: it goes on syncing, and shows the conversation or says why it can't show the request. This is tried with today's build itself, `c84bbb1a`, also while a turn is unfinished.
- [x] A step sends only what is new. `bun run measure:requests` is run for a conversation several times longer than the window, and the figures in `docs/rebuild/sync.md` are brought up to date.
- [x] `bun run check:sync` starts a conversation in one profile, reads it whole in the other, and goes on with it there.
- [x] The Report says whether the Worker or the database has to change, how much the download grows, and what was not shown.
- [x] `cd app && bun run check`, `bun run build`, `bun run check:undo` and `bun run check:script` pass.

## Scope

In: the agent, its storage, compaction, a message sent during a turn, recovery after a crash, and earlier discussions carried over. It brings `docs/rebuild/story-agent.md`, `sync.md` and `talk-pages.md` up to date. Out: new pages, what a message is about (worldcrafter-9gxz), Process, and the bookkeeping review.

A change to the Worker or a migration has to be in place before `master` is pushed. If one is needed, say so when you submit, and don't apply it.

## Report

**Where this stands.** All of it is done, and nothing is left to do before review. Round 1's four findings all held, and all four are fixed: 1, 2 and 4 in `ceec6ee6`, and 3 in `dbfaa356`. (`atelier respond` takes only the two that blocked.)

Discussions run on `pi-durable` 1.11.0, and everything they say, ask and change is kept in the world. **Neither the Worker nor the database has to change**, and `sync/combine/` is untouched.

**The store question.** `pi-durable`'s store can live in the world's own storage, so decision 2's fallback wasn't needed. Each of its commits is one agent record, saved in the same batch as our own records. It passes the library's own conformance suite in memory, in IndexedDB, and read back after each commit.

**What is ours and what is the library's.** The calls, results, summaries and requests are records of our own, in pieces written once (`docs/rebuild/story-agent.md`, "Sessions in pieces"). Only these go to the server. The library's commits stay on the device, because they say only how far it has got and can be made again from the pieces. `long.test.ts` deletes them and goes on.

**Tried with today's build**, `c84bbb1a`, built from its own commit. `bun scripts/sync-builds-trial.ts` runs both built apps in two Chromes on one world. It goes on syncing, reads and goes on with discussions begun in either, and says of a request it can't show "Another device wrote this with a newer Demiurge. Reload this page to update." During an unfinished turn that had a second message added, it showed both messages, "no answer yet" and Try again, and writing in it still synced. A turn it left unfinished was finished here. The script stays, because worldcrafter-9gxz needs the same trial.

**Sizes.**

- Discussions send about 105 MB in a heavy year instead of 537 MB. In a conversation of 120 questions, 40 times the model's window, a model call sends 1.6 KB early on and 1.5 KB at the end.
- The download grows by 89 KB compressed, from 802 to 891 KB for all scripts, against `c84bbb1a`. About 83 KB of that is `pi-durable`, which loads with the first message. What loads at the start grows by about 2 KB.

**Bugs the tests and trials found, fixed here.** `turn.test.ts` closes the page at each of a turn's 49 saves, once with the save landed and once with it lost.

- A page closed right after an answer was saved, with a message added meanwhile, asked the model again and doubled the text.
- An answer that arrived as the writer pressed Stop was kept.
- Earlier turns of an old discussion lost their Undo line once it was gone on with.
- A turn with an added message, taken up by another device, was answered before the model was given the second message.

**What round 1 changed.** A message added to a running turn could be lost, because which messages a step was sent was worked out afterwards. Each step now records it by message ID when its request is built, and an answer counts only when it saw every message. No stored shape changed, and the trial with `c84bbb1a` passes again.

- `turn.test.ts` now also presses Stop at every save of a turn with an added message, once with new words and once with words that repeat an earlier message. It closes the page at every save too, then tries again with and without a reload. On the reviewed code this found 98 wrong cases, and now none.
- It found one more bug with the same cause: an answer saved just as Stop was pressed was shown to the writer but left out of later requests. The library's state is now made again from our records whenever it lacks their newest answer.

**Known limits.**

- The library's state takes about 260 MB on the device in a heavy year, and nothing deletes it. It could be dropped for idle discussions. This is worth an item.
- If a single tool call takes up most of the window, the turn stops with "This request needs about 53306 tokens", because the newest call is never summed up. Try again and new messages then fail too, until a model with a larger window is chosen. Tried with a call of 72,000 characters in a window of 32,000 tokens. `c84bbb1a` summed nothing up.
- With a window under about 20,000 tokens, the prompt and tools leave so little room that it sums up at nearly every step.
- A turn that an old build left unfinished, once finished here, has two Undo entries, and its recorded answer lacks the text and calls from before.
- What went to Trash is named with the next message, not with one that is tried again or added to a running turn.
- Moving something to Trash still waits for an answer that is on its way, as before.
- If "Try again" is pressed on one device while another is still answering, both answers are kept, one after the other, and the discussion goes on. Tried by hand between this build and `c84bbb1a`.

**Not shown.**

- No real model was used, so how good its summaries are, and whether it uses a message added during a turn well, is untried. "The co-author's later answers show what it kept" is shown with a scripted model that answers from what it is sent.
- Not tried on the live site or on a phone.

**Checked.** `bun run check` (5,926 tests), `bun run build`, `check:undo`, `check:script`, `check:sync`, the trial with `c84bbb1a`, and screenshots of the discussion pages. The build of `c84bbb1a` is still in `app/node_modules/.cache/today/app` (ignored by Git, 428 MB) for the reviewer to use, and can be deleted.

**Size of the change.** It is large. The commit that keeps the library's store in the world stands by itself and could be reviewed first. The Trash rule and the end of `approveMutations` are mixed into the second commit.

### Responses

- 1-ity8.1: fixed in ceec6ee6ed4d07a0c349cce65a8280352eaef09a
- 1-ity8.2: fixed in ceec6ee6ed4d07a0c349cce65a8280352eaef09a
