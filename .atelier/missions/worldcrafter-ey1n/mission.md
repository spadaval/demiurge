---
schema: atelier.mission
schema_version: 3
id: worldcrafter-ey1n
title: Find writing, count it and export a readable manuscript
status: done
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

All seven items landed on master. A writer can find a line, see how much of the book is written and download the active manuscript as Markdown without configuring a model. An independent checkpoint verified all five criteria at 0b1bae11227efd44073bc0b61526cb7ac3ee53cc.

- **Shared text.** Memory and IndexedDB trials covered moves, restoration, conflicting owners, missing documents and live edits. At each width a change of alternative took the sample from 28 to 31 words and back. The writer reloaded, a reader refreshed and ten complete files matched expectations across the switches and two worlds with identical IDs. The version 6 backup retained both discussions and inactive writing. Find, counts and the manuscript omit closed inline writer notes across marks and links. Unmatched brackets stay visible. Exact backups and single-document Markdown keep the original writing.
- **Find.** Local Chromium at 320, 860 and 1,400 pixels covered keyboard, simulated touch, reader access and split panes where available. At each width, 46 queries found the expected 26 pages. The checks included plans, repeated titles, synopses, aliases, passages, loose drafts, private exclusions and five incomplete data cases. All 24 cancellations restored the original range or caret and put the next two characters in the right place. Opening beside kept the source intact. Back and Forward worked from a previously unfocused pane, including when the other pane already showed the destination. The 1,000 results took 20 pages with no extra reads or writes.
- **Counts and typing.** The browser checks included 350 page visits, six mirror inspections and three removal, restoration and reload cycles. Pending checks stayed distinct from read failures. After an automatic save succeeded, the Retry saves button disappeared without moving focus away from another control. All 72 rapid typing trials, 18 keyboard range changes, 18 input method ranges and three composition and link round trips passed.
- **Download.** Compared 18 whole files and nine backups. Trials covered repeated headings, plans, unassigned scenes, links, incomplete generation, failed saves and edits during download. Unfinished title edits on the page and in the sidebar blocked stale downloads. A fresh attempt after saving or discarding used the correct heading. A new world with three empty chapters and three plans produced a 64-byte file from the middle plan. A restored article stayed out of Drafts. In a separate trial a simulated Process left three Scratchpad paragraphs intact, applied linked records only after review and kept the source out of the 37-byte manuscript.
- **Scale.** In Bun, counting 1,001,000 words initially took 234 ms. Twenty edits took 14.9 ms. Six autosaves reused 5,994 unchanged projections. Twenty edits with queries took 69.5 ms in the Find test. Neither typing nor querying added storage reads. In local Chromium, a phrase at the end of 1,000 matching bodies took 4.7 to 17.2 ms to find across NFC and NFD. Only the 50 returned bodies needed highlight offsets. A 5,827,141-byte download took 800 ms for a writer and 690 ms for a reader. Both formatted the same content twice, tracked in worldcrafter-in11.

Tests on both storage adapters settled the recovery question raised in plan finding 1-zkvv.3. Reopening an interrupted generation in a writable editor scheduled a save without another keystroke. Readers kept the incomplete state. Recovered text only counted after a successful save and confirmation read. The manuscript download stayed blocked until then.

All seven items passed their merge checks. All eight assembled suites passed on the same commit. TypeScript, Biome and 4,427 tests across 168 files passed on master. PRODUCT.md and DESIGN.md describe the delivered behavior. The 18 review rounds averaged 2.57 per item. The median time from review start to verdict was 5 minutes 55 seconds. All six new findings after round one were resolved.

A separate editor issue, worldcrafter-plnj, reproduces without Find when an arrow follows Home or End. React test warnings remain tracked in worldcrafter-d93c and worldcrafter-r0xk. The owner can judge search relevance, result density and manuscript readability. Local trials cannot establish physical phone ergonomics, Safari behavior, assistive technology announcements, live model or sync behavior, deployed worker behavior or completion of a disk save after browser handoff.

## Plan responses

- 1-ajuz.1: fixed in 0b3d5d54d560125dcc7a2606c08a4a4039a70078
- 1-zkvv.1: fixed in 0b3d5d54d560125dcc7a2606c08a4a4039a70078
- 1-zkvv.2: fixed in 0b3d5d54d560125dcc7a2606c08a4a4039a70078
- 1-zkvv.4: fixed in 0b3d5d54d560125dcc7a2606c08a4a4039a70078
- 1-zkvv.3: declined: createSession compares canonical editor content with the stored original after initializing both versions and calls changed() on a difference. In memory and fake IndexedDB a writable reopen was unsaved and flush persisted ready without a manual edit. Readers kept generating. The revised plan tests both paths and requires a confirmed saved recovery before download.

## Authorization

- Go-ahead from owner for the plan at d7227e0c3e247316c6c543bc896100466a506aec, relayed by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891, 2026-12-21T18:54:22.105Z: Continue this work. The fifth mission of the authorized authoring brief covers global search, scene/chapter/book/world word counts and readable Markdown manuscript export using one shared active-prose selection in telling order that excludes trashed items.
