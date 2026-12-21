---
schema: atelier.item
schema_version: 3
id: worldcrafter-598n
title: 'Talk: an unsent New topic tab survives a reload as "This topic doesn''t exist (any more)"'
status: open
mission: worldcrafter-ygt7
labels:
- talk
- ui
priority: medium
blocked_by:
- worldcrafter-221a
implementers: []
ready: null
trivial: null
caused_by: worldcrafter-rmce
created_at: 2026-12-06T20:44:20.476138143Z
---

## Goal

A topic opened with "New topic" (or Talk on a scene with no topic yet) is a draft held in memory until its first message (`talk.drafts` in `app/src/app/talk.ts`), but its tab is saved with the other tabs. After a reload the draft is gone and the tab stays, labelled "New topic", and opening it shows "This topic doesn't exist (any more)." (`TopicPage` in `app/src/app/topics.tsx`). Each unsent draft left behind adds another dead "New topic" tab. `worldcrafter-c3b8` saw two of them pile up in a real world.

## Done when

- [ ] Reloading with an unsent topic draft open leaves no dead tab: either the draft and what was typed in it survive the reload, or its tab is dropped on load. Decide which in the item and say why.
- [ ] An app test opens a new topic, reloads the app on the same storage and key-value store, and finds no "This topic doesn't exist" sheet.

## Scope

In: `app/src/app/talk.ts`, `app/src/app/topics.tsx`, `app/src/workspace/tabs.ts` if the tab is dropped on load, and tests.
