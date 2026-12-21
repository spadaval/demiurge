---
schema: atelier.item
schema_version: 3
id: worldcrafter-598n
title: 'Start a discussion with the first message and rename it after sending'
status: building
mission: worldcrafter-ygt7
labels:
- talk
- ui
priority: medium
blocked_by:
- worldcrafter-221a
- worldcrafter-70wn
implementers:
- thread:delegated-task:command%3Amcp%3A8067ad24-24d6-46c2-859b-e8045ad0d0a8%3Adelegate-task%3Ad8471a35-485d-4508-b6a0-0cebb1ddbd47
ready: null
trivial: null
caused_by: worldcrafter-rmce
created_at: 2026-12-06T20:44:20.476138143Z
---

## Goal

A topic opened with "New topic" (or Talk on a scene with no topic yet) is a draft held in memory until its first message (`talk.drafts` in `app/src/app/talk.ts`), but its tab is saved with the other tabs. After a reload the draft is gone and the tab stays, labelled "New topic", and opening it shows "This topic doesn't exist (any more)." (`TopicPage` in `app/src/app/topics.tsx`). Each unsent draft left behind adds another dead "New topic" tab. `worldcrafter-c3b8` saw two of them pile up in a real world.

Open a focused composer on the subject. Derive a short title from the first nonblank message, then allow inline rename after send. An unsent draft must not leave a dead topic link.

## Done when

- [ ] Test first input, first send, whitespace and Unicode, rename while waiting and after a reply, save failures and reload. Preserve the topic ID, previous links, edited session prompts and historical requests.
- [ ] Keep unsent typing across tab switches. Guard reload and departure while dirty. Keep the composer on a valid subject until the first durable message. Exercise older restored missing drafts without confusing them with stored topics or failed reads.
- [ ] Check split panes, reader mode, keyboard and phone widths. Update PRODUCT.md and DESIGN.md.
- [ ] Host a passage draft in memory on its scene discussion sheet. Test a second selection while typing, stale anchors, open beside and reload. Reuse the worldcrafter-70wn guard. Never put an unsent passage ID or text into a saved link.
- [ ] Run `bun run check` in app.

## Scope

App Talk, topic sheets, composer, tabs and first-turn title handling. No persistence of unsent text by default.
