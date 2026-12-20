---
schema: atelier.mission
schema_version: 3
id: worldcrafter-ncx2
title: Open the world, folders and chapters and start writing directly from their pages
status: open
labels: []
lead: mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
planners:
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
created_at: 2026-12-20T11:47:03.466Z
---

## Why

On 19 December 2026 the owner asked for two places to work, Manuscript and World, and a way to start a page where it belongs. At 2a7e79a a writer can plan three chapters offline, but clicking a chapter just folds it. A new character still starts in a form, and removal has no restore page.

## Outcome

Open a world and see where to resume writing. Open a folder, book or chapter and see its contents even before writing prose. Start a character, article or scene there, type its title immediately and come back to every word. Recover removed work from Trash. Planning, continuity and versions stay within reach without competing with the two places.

## Success criteria

- In app tests and an offline walkthrough, follow old links, restore split panes and navigate Back. World home is current only while shown in the focused pane. Edit the local name, summary, premise and craft defaults, reopen the Scratchpad, follow an active recent entry and reload. Checking out an earlier version keeps the local name.
- Exercise both nested lens groups and the workspace utilities by keyboard and in the drawer. With the rail hidden, the dialog closed and two panes open, timer tests prove one writer checkpoint per eligible interval and none for a reader. Existing history, other-world isolation, checkout guards, Settings and discussion links still work.
- In app and route tests, open, fold, move, rename and revisit folders and repeated book and chapter titles independently. Outline three empty chapters and fill the middle one. Verify summaries, child order, numbering, first prose on an existing plan and unassigned scenes against the stored identities after reload.
- From Cast, a nested folder and a chapter, create a character, article and scene with no preliminary form. Verify focused titles, destination, immediate typing and one saved identity across held refresh, tab changes, failed saves, retry and reload. Include a reader and two panes on the same page.
- Remove and restore a planned scene, written scene, each article family and loose prose through the UI. Check links, prose, stale tabs, unsaved edits, failure and reload. Only a restored loose document returns to Drafts. Neither recents nor ordinary readers disclose removed work or Scratchpad prose.
- Run `bun run check` in app on every item and assembled master. Check keyboard focus, touch targets and layout on desktop and at 320px and 860px. Update PRODUCT.md and DESIGN.md with each delivered interaction. Record remaining judgments about density and discoverability for the owner. Local checks cannot establish physical phone behavior, live sync or deployed service worker behavior.

## Scope

The enabler worldcrafter-m0mw verifies first-save ownership before expanding creation. The first visible path worldcrafter-5cci replaces Overview with World home and establishes how a sheet keeps edits across navigation.

Delivery uses these independently reviewed items. Prefer this order on the shared checkout. Only actual dependencies block starting work.

- worldcrafter-2kjt groups navigation and moves Versions into workspace controls.
- worldcrafter-3oqu opens folder collections. worldcrafter-z98y adds direct character and article creation there and at existing entry points.
- worldcrafter-22q8 opens book and chapter pages. worldcrafter-x5h8 adds direct scene creation in context.
- worldcrafter-u9cg adds removal and restore controls and a separate Trash page.

Keep the Night Edition workspace and preview tabs. Exclude a mode switcher, changes to world removal or import, permanent deletion, new storage formats, new model requests, Scratchpad processing, discussion redesign, document tools, global search, counts and export.

## Authority

The owner approved the [authoring direction](../../../docs/shaping/demiurge-ia-authoring-rework.md) and delegated local implementation, tests, independent review, Atelier merges and pushes to master. The lead can decide reversible engineering details within that direction. Stop the affected step for owner judgment on product changes, irreversible actions, credentials, spend, security or data loss. No deployments, live service changes, purges, dev servers or watch commands.

## Result

## Plan responses

- 1-ikz9.1: fixed in 9f69ad67e041be018dd8c4827e252f67e328cb08
- 1-ikz9.2: fixed in 9f69ad67e041be018dd8c4827e252f67e328cb08
- 1-u7n1.1: fixed in 99d8a9e285aa53cdce72919eec311f7188771365
- 1-u7n1.2: fixed in 99d8a9e285aa53cdce72919eec311f7188771365
- 1-u7n1.3: fixed in 99d8a9e285aa53cdce72919eec311f7188771365

## Authorization

- Go-ahead from owner for the plan at ff3cfba4de2f873796305d2eed17622a2d39534d, relayed by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891, 2026-12-20T12:04:10.549Z: Execute the program across its five sequenced, bounded Atelier missions. Mission 2 covers Manuscript and World navigation, World, folder and chapter pages, Versions, direct page creation after worldcrafter-m0mw, and recoverable Trash controls.
