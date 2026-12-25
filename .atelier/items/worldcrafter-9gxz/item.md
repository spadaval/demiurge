---
schema: atelier.item
schema_version: 3
id: worldcrafter-9gxz
title: Record what each message to the co-author is about, in a shape today's build still syncs
status: building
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

- [ ] A message can carry a subject of its own. One without it is about its topic's subject, so every message from before keeps its meaning.
- [ ] The co-author is given the context of the subject of the message it answers, and earlier messages keep the context they were sent with. A test asks about two pages in one conversation.
- [ ] There is one function that lists the conversations about a page, by topic and by message.
- [ ] Sync, a backup and going back to an earlier moment keep the subject. When two devices replied in one conversation, both keep theirs.
- [ ] Two older builds, `c84bbb1a` and `master` just before this item, pull such a conversation, go on syncing, and answer in it. The trial has a conversation about the world with messages about a chapter and the Scratchpad, once answered and once with the last turn stopped. It uses the builds themselves and not a reading of their code.
- [ ] `docs/rebuild/talk-pages.md` describes it, and no longer says that the Worker checks scopes.
- [ ] `cd app && bun run check`, `bun run build` and `bun run check:sync` pass.

## Scope

In: the message record, the context it is answered with, the listing, sync, and their documentation. Out: anything the writer sees. Following and pinning are worldcrafter-f31n's.
