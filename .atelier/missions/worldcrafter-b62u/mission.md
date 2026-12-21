---
schema: atelier.mission
schema_version: 3
id: worldcrafter-b62u
title: Protect newer writing and explain what goes into a request
status: done
labels: []
lead: mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
planners:
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
created_at: 2026-12-21T10:51:55.891Z
---

## Why

On 19 December 2026 the owner asked for [writing tools that explain their suggestions and respect the writer’s edits](../../../docs/shaping/demiurge-ia-authoring-rework.md#5-reconciling-documenttools-and-night-edition). At 8c324a9, applying an older Bookkeeping suggestion overwrote a newer saved summary. Leaving a tab lost the work under review. A linked article appeared to be a manual pin and the first letter on a new article pushed the text down.

## Outcome

A writer can leave a draft, return to the same suggestions and compare the exact changes before acting. A stale approval cannot replace newer work. From the writing, the writer can check what the scene has established and why the model saw particular material.

## Success criteria

- Interrupt a saved proposal decision before the batch writes. During reconnect, close the review or replace its contents. Verify stale Accept and Decline leave the current saved proposal and story untouched. Check valid retry and a lost acknowledgement.
- Save a newer summary between Review and Apply and during a queued Apply. Reopen the article and check the writer’s text and notes. Exercise the same protection on scenes, facts and discrepancies with simulated models, memory and IndexedDB. Verify unrelated edits, Trash, changed links, recreated records, failure, retry and a lost acknowledgement. One approval creates at most one change.
- Type through first save on a new article. Check caret position and focus on success and failure. Split, join, undo and reload anchored paragraphs with the toolbar absent. Keep beat assignments and passage alternatives intact.
- Switch tabs and panes mid-request and after completion. Recover the direction, previews and unapplied suggestions without extra model calls. Compare changed words and inspect the complete source and proposal. Try accepting after editing the target, changing alternatives or reopening the document. Check dismissal, departure and Versions offscreen. Refuse removal during affected operations. Hide idle work in Trash and refuse stale use after restoration.
- Compare Prompt and Write & revise explanations against captured chat and completion requests. Distinguish manual pins, automatic links and matching names. Account for exclusions, budget cuts and window limits. Verify ordering, edited requests, save and reload, old requests and a fresh scene.
- Use a flashback, a mistaken belief, a withheld fact, a planned scene and a beat note that differs from the recorded telling. Verify “At this point” against story time and reader order before and after a move and Trash restoration. Check untracked information without sending a request or changing the story.
- Run `bun run check` on each item and assembled master. Test keyboard, split panes, readers, two worlds and local Chromium at 320, 860 and desktop widths. Keep Scratchpad and Trash out of automatic requests. Update PRODUCT.md and DESIGN.md. Leave toolbar density, comparison readability and discoverability to the owner. Local trials do not verify live providers, physical phones, Safari, deployed workers or cross-device sync.

## Scope

- **First complete path.** worldcrafter-kd6e protects an individual Bookkeeping approval from the simulated review through the final write and reload.
- **Enablers.** worldcrafter-g7yj protects saved decisions during reconnect before worldcrafter-kd6e reuses that write path. worldcrafter-vfow keeps the first keystroke steady and tracks anchors with the editor. worldcrafter-6i2j carries writing previews across panes and supplies the shared lifetime and departure guards.
- **Delivery.** worldcrafter-gs2x retains Bookkeeping reviews with their original checks. worldcrafter-z2ab compares the words the writer is reviewing. worldcrafter-uiqt explains saved requests in both writing surfaces. worldcrafter-bp3y shows the scene knowledge check on demand.

Keep Night Edition continuation, Outline & versions, writing presets, Links & citations, Bookkeeping and the current model roles. Exclude background discovery, inferred timeline changes, automatic draft restoration after reload, a new approval policy for Discussions, partial acceptance of Process sets, search, counts and export.

## Authority

The owner authorized the five missions in the authoring brief, reversible engineering decisions, local checks, independent reviews, Atelier merges and pushes to master. Ask the owner before changing product direction, using credentials, incurring spend or taking security, data loss or irreversible decisions. No live services, deployment, dev servers, watches or skipped checks.

## Result

All eight items reached master. An independent checkpoint verified all seven criteria and audited the four updated browser trials at f5242ef8. A writer can return to an unfinished review, see exactly which words would change and check what went into a request. An older suggestion can no longer replace a newer summary in the cases reproduced before this mission.

- **Reconnect.** The 36 decision trials covered closing a review, replacing a proposal under the same ID and losing a save acknowledgement. A refused decision made no change. A completed decision survived reopening with one commit. All 30 interrupted staging trials and six retries after an outage passed.
- **Bookkeeping.** Newer summaries, unsaved drafts and changes made while a write waited survived. A retry left one fact or discrepancy, including after a lost acknowledgement. In nine scene trials the saved document still contained one word during all four simulated requests. The query reported seven words from the editor. All seven survived release and reload. The trial checked storage during the calls because releasing the document explicitly saves it.
- **First edits and passage boundaries.** Across nine successful, delayed and failed first saves, the article text and caret moved zero pixels. The 96 additional checks covered delayed annotations and passage changes, including edits with the toolbar absent. Six browser trials kept neighboring paragraphs independent across joins, Undo and alternative switches.
- **Returning to work.** The 79 writing trials covered leaving, closing, returning, failed saves and repeated insertion. A repeat left one passage and one provenance record. Stop kept an inspectable request attempt with no insertable preview. The 88 Bookkeeping return trials and separate dismissal, first-link and unreadable-annotation trials passed. Stale writing previews remained available to copy or discard. Unfinished previews and Bookkeeping reviews stay in memory until discard or reload.
- **Comparisons and requests.** The tests compared complete versions, formatting, whitespace, link destinations and stale sources. All 78 simulated chat and completion requests showed the saved task and exact message text. The 72 with earlier captures matched. Inspecting the explanation made no extra requests. The tests distinguished pins, scene links and alias matches, checked budget cuts and kept Prompt edits through section changes.
- **At this point.** The flashback distinguished the reader's earlier disclosure from the character's belief at opening. Moving, removing and restoring the confession changed the reader's evidence. The beat note stayed separate from recorded disclosures. The 42 scene trials passed. Back and Forward worked even with another pane already showing the scene. With 200 extra scenes, Chromium showed all 409 rows in 201 ms here. Two tasks took 65 and 64 ms. The runs with 30 and 100 extra scenes recorded no long tasks.
- **Verification.** All 23 combined suites passed on f5242ef8. TypeScript, Biome and all 3,923 tests across 155 files passed. Local Chromium trials covered 320, 860 and 1,400 pixels, keyboard, simulated touch, reader access, split panes and three-pane navigation at 1,920 pixels. Two worlds sharing document IDs kept their work separate. Neither Prompt nor Write & revise included Scratchpad or removed prose.

The eight items took 20 review rounds, averaging 2.5 per item. The median time from review start to verdict was about 6 minutes 53 seconds. Seven new findings appeared after round one. All were resolved. Existing React test warnings remain tracked in worldcrafter-d93c.

A separate follow-up, worldcrafter-z36c, covers a held writing response across simulated page restoration. It arrived after restore with the same version and source. The trials did not establish what happens if the active version changes while the page is cached.

The owner can judge whether the four tools leave enough space for writing, how easy it is to compare long passages on a phone, and whether the scene link followed by a disclosure is easy to find. Local trials do not verify physical phones, Safari, live providers, deployed workers or cross-device sync.

## Plan responses

- 1-eivb.1: fixed in b504eab26b85031c9a9ef2e53dd372d04a4b16c8
- 1-eivb.2: fixed in b504eab26b85031c9a9ef2e53dd372d04a4b16c8
- 1-fsnj.1: fixed in b504eab26b85031c9a9ef2e53dd372d04a4b16c8
- 1-fsnj.2: fixed in b504eab26b85031c9a9ef2e53dd372d04a4b16c8
- 1-fsnj.3: fixed in b504eab26b85031c9a9ef2e53dd372d04a4b16c8

## Authorization

- Go-ahead from owner for the plan at c0061a7bfa4260b89553e882ba330b22998e79ef, relayed by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891, 2026-12-21T11:09:11.553Z: Continue this work. The five-mission authoring brief covers Mission 4’s readable request breakdown, At this point, steady article toolbar, retained previews and suggestions, and word-level comparisons on the shared revision-checked proposal contract. Bookkeeping approvals must protect newer human edits.
