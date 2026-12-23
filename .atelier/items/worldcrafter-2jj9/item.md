---
schema: atelier.item
schema_version: 3
id: worldcrafter-2jj9
title: Give the sidebar its icons back, and make empty pages look designed on any screen
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 665bfe62-a191-48a8-8882-ac5db44dfd96
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T21:06:25.807Z
---

## Goal

Sumeet, on the redesign (worldcrafter-2gyr): the empty Scene order page "looks like a CSS load error, not like a real page", and the sidebar's icons were "stripped of all personality and style and substance". Both are right. The redesign was only looked at in a 1440px window, where pages pinned 96px from the left look centred. Give the sidebar back its icons and room, and make empty pages look designed at any width.

## Ready for review

- [x] Every sidebar row starts with an icon, or a scene with its number. Planning pages and books are brass, articles have an icon and colour for their kind, and the head has the emblem. An article's tab has the same icon as its row.
- [x] Each empty planning page has a drawing of its own subject, its name, a sentence and the way to begin, in the middle of the page at 390, 1440 and 2750px.
- [x] Pages other than prose are centred on wide windows, and Home's title stays clear of its castle.
- [x] `bun run check` passes, and so does `bun run shots` at 1440x900 and 390x844.

## Scope

- `app/src/app/`: `empty-sky.tsx` (new), `planning-page.tsx`, `rail.tsx`, `rail-tree.tsx`, `view-icons.tsx` and their CSS, and `DESIGN.md`.
- Not the layout of the writing page, the sidebar's two halves or what any page can do.

## Report

- The five empty planning pages share one night sky and each has its own drawing in it (`empty-sky.tsx`). They replace the small dial.
- Sidebar rows went from 28px and 13px text to 32px and 14px. Names have slightly less width: an article's icon takes 9px more than its dot did.
- `.page-sheet` and the planning pages' sheet are centred. At 1440px list pages hardly move, and the 640px ones now line up with prose.
- Home's sky grows with the window, so the centred title stays below the castle.
- Checked: `bun run check` (5,255 tests), 127 shots at 1440x900 and at 390x844, and pictures of the empty pages at 2750x1650 looked at by hand. `bun run shots` still has no wide size by default; DESIGN.md now says to look at 2560px.
- Review is by Opus 5.6, as Sumeet asked for this work.

### Responses

- 1-943b.1: fixed in 1df1b95fff2eb9654b5875337b37a077329f03e4
