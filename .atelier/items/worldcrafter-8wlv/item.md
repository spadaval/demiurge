---
schema: atelier.item
schema_version: 3
id: worldcrafter-8wlv
title: Move a scene's details into its side column, and drop the Scene details page
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 905adc02-8d96-421b-845f-771f42259f38
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T01:06:31.931Z
---

## Goal

A written scene had two pages: its text, and a "Scene details" page behind its menu that nobody would look for. Some of what the page had was also in the Links panel beside the text. Sumeet agreed on 2026-12-24 (`worldcrafter-7o4n`) to remove the page and move what only it had into the scene's side column.

## Ready for review

- [x] The bar of a scene has Details in place of Links. It shows the summary and viewpoint (both can be changed there), the articles the scene is linked to and those its text mentions, every other record it touches, its citations, its gaps, and "The story so far".
- [x] "Scene details" is gone from every menu. An address of a written scene's record (`/world?at=scene:…`) turns into its text with Details open, in the same tab.
- [x] A planned scene, and one whose text is gone, keep their page. Start writing turns that page into the text, with nothing open beside it. Pressing a scene whose text is gone in the sidebar, or an address of that text, opens the page.
- [x] A tab that can only read has Details too, with nothing to change in it.
- [x] Closing Details keeps a half written citation, and a summary that failed to save is still listed on Home.
- [x] A half written reason for a gap goes along from a planned scene's page to its Details, and Home's link opens it there.
- [x] In Details the title stays while the rest scrolls, so the ✕ covers no control (the shot `details-end` checks it at every scroll position).
- [x] The ✕ of an open tool stands at the tool's own edge on a wide window.
- [x] `bun run check` passes, and the scene, details and article shots pass at 3840x2160 and at 768x852 with a finger.

## Scope

A scene's side column, its record page, and the ways to that page. Events, motivations, facts and questions keep their pages.

## Report

A written scene now has one page. Details, beside its text, has everything the old page had, except for what the writing page shows already: the title, story time, chapter, word count, beats and discussions.

`scene-details.tsx` holds the panel, and `story-sheet.tsx` the surroundings that it shares with the World's pages.

"The story so far" no longer repeats the beats. They stand beside the text, and a planned scene has none.

When a document turns out to be gone, `openDocument` closes its tab as before, or turns it into the page its caller names. A scene's text names the scene's page, so every link to that text ends up there.

`replaceTab` now closes the first tab when the page it turns into has a tab already. Before, the old tab stayed open, and would have jumped back to the scene each time it was pressed.

### Responses

- 1-52x9.1: fixed in cea5edd145338c7ea8cbe3fe20c4d1419ac73b27
