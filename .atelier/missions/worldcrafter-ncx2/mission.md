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

Writers can resume a world, open a folder or chapter, create writing there and get it back from Trash. All eight items landed on master. The following checks used the assembled app at 95641562edd11df296e7aa6c73bd8f3ef81cb619 in isolated Chromium worlds at 320, 860 and 1,400 pixels unless noted.

- **World home.** Saved a local name, summary, premise and all five craft defaults. Reload preserved all eight fields. The same Scratchpad reopened and a recent article opened again after reload. An earlier checkpoint kept the new local name. App tests cover the current-page marker as focus moves between restored panes.
- **Navigation and Versions.** Keyboard navigation and Back reached the planning and continuity pages, Scratchpad, discussions, Settings and World home. Escape returned focus from Versions to its trigger in the open drawer, then to the sidebar toggle. The desktop writer kept one checkpoint timer with split panes and a hidden rail. Two triggers without an edit wrote one checkpoint. A second, read-only tab had no timer.
- **Collections.** Eight distinct folder links survived reload at each width. Outlined three chapters, moved one into the middle and started prose on its planned scene. Scene 6.1 kept its identity. App tests cover independent folds for repeated titles, unassigned scenes, field recovery, order and numbering.
- **Direct creation.** Cast made a person in People. A nested folder made an organisation in that folder. Neither created prose before typing. While the first article refresh was held, both sentences reached one document and survived reload. A chapter scene kept its owner, title and prose. A failed read after creation recovered one saved document on retry. The book and its scene also reopened side by side on desktop.
- **Recovery.** After closing Trash and reloading, restored a planned scene, written scene, person, organisation, object, place and loose draft. All 21 cycles matched the original documents and story records. Only the loose draft returned to Drafts. Held and failed reads, stale links, partial records, summary retries and aborted removals exercised editor suspension, rollback and focus. Tests cover active lookup and model context.
- **Verification.** Every item passed the merge check. On master, `bun run check` passed TypeScript, Biome and 2,565 tests across 132 files. PRODUCT.md and DESIGN.md describe the interactions. The eight items took 16 review rounds. Git timestamps give a median of about five minutes from opening a review to verdict. Two new findings after round one concerned timeline failures and sidebar focus. Both were resolved.

The independent checkpoint repeated the full check and tested the interactions between items. Three same-titled chapters kept their separate identities. Adding a scene in a chapter whose only scene was in Trash and restoring the original produced scenes 2.1 and 2.2. A failed first prose save blocked removal. A reader could inspect Trash but could not restore. The checkpoint found no blocker. Follow-ups worldcrafter-70wn and worldcrafter-4eny track the narrower checkout guards and redundant Scratchpad marker.

The owner can judge whether notes crowd out recent writing on World home, whether sidebar titles and collection pages leave enough room for the creation controls, and how easy it is to find Versions and Trash. On a phone, check the density of the Trash list and the prominence of Move to Trash. Local checks do not verify physical phones, Safari, deployed service workers, live sync or real model providers.

## Plan responses

- 1-ikz9.1: fixed in 9f69ad67e041be018dd8c4827e252f67e328cb08
- 1-ikz9.2: fixed in 9f69ad67e041be018dd8c4827e252f67e328cb08
- 1-u7n1.1: fixed in 99d8a9e285aa53cdce72919eec311f7188771365
- 1-u7n1.2: fixed in 99d8a9e285aa53cdce72919eec311f7188771365
- 1-u7n1.3: fixed in 99d8a9e285aa53cdce72919eec311f7188771365

## Authorization

- Go-ahead from owner for the plan at ff3cfba4de2f873796305d2eed17622a2d39534d, relayed by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891, 2026-12-20T12:04:10.549Z: Execute the program across its five sequenced, bounded Atelier missions. Mission 2 covers Manuscript and World navigation, World, folder and chapter pages, Versions, direct page creation after worldcrafter-m0mw, and recoverable Trash controls.
