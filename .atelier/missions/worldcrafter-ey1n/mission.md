---
schema: atelier.mission
schema_version: 3
id: worldcrafter-ey1n
title: Find writing, count it and export a readable manuscript
status: open
labels: []
lead: mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
planners:
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
created_at: 2026-12-21T18:38:58.703Z
---

## Why

On 19 December 2026 the owner asked for [the fifth part of the authoring rework](../../../docs/shaping/demiurge-ia-authoring-rework.md#6-sequenced-delivery--core-authoring-basics). Writers need to find a remembered line, judge how much they have written and read the book outside Demiurge. A world backup includes private working material. Counting the model's Markdown also counted five formatting tokens in a ten-word passage.

## Outcome

A writer working offline without a configured model can search the current world, see scene, chapter, book and world manuscript word counts and save a readable Markdown manuscript. Search, counts and export agree about the active scene text and telling order.

## Success criteria

1. Exercise one shared selection on memory and IndexedDB across moves, Trash, restore, incomplete or conflicting ownership and active edits. Verify the same scene text reaches all three tools. Test a closed inline note across marked text and a link, unmatched brackets and a note-only paragraph. Find, counts and the manuscript omit closed notes and keep unmatched brackets.
2. Find a remembered scene line, a plan, a book or chapter by title and by synopsis, a Wiki name or alias, an article passage and a loose draft by Command+K, Control+K or a visible touch control. Test repeated titles, results after edits, Escape to the original selection, Back, opening beside, no results and partial failure. Exclude removed or disputed text, Scratchpad, conversations, container notes, book craft fields and other worlds. Confirm no external calls.
3. Compare all four totals with hand counts after editing in a split pane, changing the active alternative, moving a scene, removing it, restoring and reloading. Check unassigned writing, empty plans, multilingual words, formatting and incomplete generation. Measure the time to search and update totals on a larger fixture and check storage work while typing.
4. Read a downloaded Markdown file against a complete expected manuscript with repeated titles, unassigned scenes, formatting and links. Verify it excludes private work and never silently loses writing on read or save failure.
5. Run `bun run check` on each item and assembled master. Run local Chromium trials at 320, 860 and 1,400 pixels with keyboard, simulated touch, reader and split-pane access. Check backup compatibility. Update PRODUCT.md and DESIGN.md. Leave result relevance, density and manuscript readability for owner judgment. Local tests cannot establish physical phone, Safari, live sync or deployed worker behavior.

## Scope

- **Enablers.** worldcrafter-skjo selects saved scene prose safely. worldcrafter-pdd6 establishes reader-visible text, formatting and word boundaries.
- **First complete path.** worldcrafter-rub3 connects that selection to live writing and a world total on World home.
- **Delivery.** worldcrafter-ub73 shows scene, chapter and book counts. worldcrafter-7vtj downloads a readable manuscript. worldcrafter-sgwl finds pages and remembered lines. worldcrafter-b8lv opens the right result by touch or keyboard.

Exclude cross-world search, remote indexing, new model calls, changes to backups or import, print layout and permanent deletion.

## Authority

The owner authorized the five missions in the authoring brief, reversible engineering decisions, local checks, independent reviews, Atelier merges and pushes to master. Ask the owner before changing product direction, using credentials, incurring spend or taking security, data loss or irreversible decisions. No live services, deployment, dev servers, watches or skipped checks.

## Result

## Plan responses

- 1-ajuz.1: fixed in 0b3d5d54d560125dcc7a2606c08a4a4039a70078
- 1-zkvv.1: fixed in 0b3d5d54d560125dcc7a2606c08a4a4039a70078
- 1-zkvv.2: fixed in 0b3d5d54d560125dcc7a2606c08a4a4039a70078
- 1-zkvv.4: fixed in 0b3d5d54d560125dcc7a2606c08a4a4039a70078
- 1-zkvv.3: declined: createSession compares canonical editor content with the stored original after initializing both versions and calls changed() on a difference. In memory and fake IndexedDB a writable reopen was unsaved and flush persisted ready without a manual edit. Readers kept generating. The revised plan tests both paths and requires a confirmed saved recovery before download.

## Authorization

- Go-ahead from owner for the plan at d7227e0c3e247316c6c543bc896100466a506aec, relayed by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891, 2026-12-21T18:54:22.105Z: Continue this work. The fifth mission of the authorized authoring brief covers global search, scene/chapter/book/world word counts and readable Markdown manuscript export using one shared active-prose selection in telling order that excludes trashed items.
