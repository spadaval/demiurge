---
schema: atelier.item
schema_version: 3
id: worldcrafter-9gxz
title: Record what each message to the co-author is about, in a shape today's build still syncs
status: in_review
mission: worldcrafter-9t1b
labels: []
priority: high
blocked_by:
- worldcrafter-2tw1
implementers:
- thread:delegated-task:command%3Amcp%3Ae314df07-ea5d-4852-b153-f94289e30a54%3Adelegate-task%3A5b11064f-65d0-4887-8a7e-690f67690f83
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T02:49:40.356Z
---

## Goal

A message to the co-author says what it is about, so one conversation can follow the writer from page to page and still be listed on every page it was about (decision 4). worldcrafter-f31n builds the sidebar on this, and changes nothing in how it is stored.

It is apart from worldcrafter-2tw1 because it has its own risk. Today's build stops syncing when it pulls a topic of a later version or a subject of a kind it doesn't know. `architecture.md` ("Conversations and sync") says what it lets through.

## Ready for review

- [x] A message can carry a subject of its own. One without it is about its topic's subject, so every message from before keeps its meaning.
- [x] The co-author is given the context of the subject of the message it answers, and earlier messages keep the context they were sent with. A test asks about two pages in one conversation.
- [x] There is one function that lists the conversations about a page, by topic and by message.
- [x] Sync, a backup and going back to an earlier moment keep the subject. When two devices replied in one conversation, both keep theirs.
- [x] Two older builds, `c84bbb1a` and `master` just before this item, pull such a conversation, go on syncing, and answer in it. The trial has a conversation about the world with messages about a chapter and the Scratchpad, once answered and once with the last turn stopped. It uses the builds themselves and not a reading of their code.
- [x] `docs/rebuild/talk-pages.md` describes it, and no longer says that the Worker checks scopes.
- [x] `cd app && bun run check`, `bun run build` and `bun run check:sync` pass.

## Scope

In: the message record, the context it is answered with, the listing, sync, and their documentation. Out: anything the writer sees. Following and pinning are worldcrafter-f31n's.

## Report

**Where this stands.** All of it is done, and nothing is left to do before review.

A message to the co-author can say what it is about, so one conversation can follow the writer from page to page and is listed on every page it was about. **Neither the Worker nor the database has to change.** Both older builds pull such a conversation, go on syncing and answer in it.

**The shape.** A message of the writer's has an optional `about`, in the shape of a topic's `scope`. Without it, the message is about its topic's scope. Nothing else in the talk records names it. `pending.context.packet.scope` stays the topic's, because older builds stop syncing at another there, but its sections and `text` are the message's own. So an older build that tries a stopped turn again still gives the model the right page.

**What worldcrafter-f31n uses.**

- `Talk.start` and `Talk.send` take `about` in their options. `Talk.add` and `Talk.nextTurn` take it as their last argument. `AppTalk` in `app/src/app/talk.ts` doesn't pass it on yet, because no page can choose it.
- `topicsOn(topics, subjects, target, story)` in `talk/scope.ts` is the one function that lists, by topic and by message. The four places that list discussions already use it, with `AppTalk.subjects`.
- The pages change nothing for the writer until a message has a subject. A discussion with one is then listed on that page, and has a Talk note in the scene.

**The context.**

- A message with its own subject gets that subject's context, under a line saying what it is about and what the conversation as a whole is about.
- A message added to a running turn brings its context if nothing before it in the turn was about the same thing.
- On another device, where the earlier contexts aren't, each earlier message starts with a line such as "(About scene:arrival)".

**A bug fixed in combining.** When two devices replied apart, and this one's unanswered turn had a second message added, combining renumbered the turn's last message but not its first. The turn then began at the other device's message, and the model was sent the wrong question. `merge.test.ts` and `combined.test.ts` fail without the fix. It was in worldcrafter-2tw1.

**Tried with the builds themselves**, `c84bbb1a` and `e8e2010b`, with `bun scripts/sync-builds-trial.ts`. The new part has a conversation about the world, with a message about a chapter and one about the Scratchpad. It is tried answered, and with a stopped turn about each. The older build shows every message, writes in a scene that arrives here, asks a question of its own, and finishes both stopped turns with the right page in the request. The subjects are all still there afterwards. As no page can choose a subject, the script sends those messages through the talk service in the page.

**Known limits.**

- If a turn has a message added about another page, and an older build answers it, the model gets only the first message's context.
- An older build lists the conversation only under its topic's scope.
- Every message about the Scratchpad stores and syncs its own copy of the chosen text. Many messages about a long pad would add up.
- If one device tries a turn again while the other adds a message to it, the model isn't sent the first answer when the added message is answered. Nothing said is lost. This was so before.
- What the messages are about is read once when a world opens: 200 ms in Chrome on this machine for a heavy year of 12,000 messages. The world doesn't wait for it. After that only discussions that changed are read, in 1 to 2 ms.

**Not shown.** No real model was used, so how well one follows a conversation that changes subject is untried. Nothing was tried on the live site or a phone.

**Checked.** `bun run check` (5,941 tests), `bun run build`, `check:sync`, `check:undo`, `check:script`, and the trial with both older builds. As the combining rule changed: `trial-sweep.ts` over seeds 1 to 20,000 of the rule, with and without deletions, 1,500 and 1,000 seeds in memory, and 200 on IndexedDB. None failed. The random steps now also give messages a subject and add messages to a running turn. `turn.test.ts` closes the page, or presses Stop, at every save of a turn whose two messages are about different things.

**For the reviewer.** The build of `e8e2010b` is in `app/node_modules/.cache/before/app/dist` in this worktree, and that of `c84bbb1a` in `app/node_modules/.cache/today/app/dist` in the worktree `t3-6be1107f-0ff911ab309c8d94`. `/tmp` is near its quota on this machine, partly from 34 `demiurge-chrome-*` folders that earlier runs left. One run of the trial failed on that. Setting `TMPDIR` to a short path on the home disk avoids it. I left those folders alone, as they aren't mine.
